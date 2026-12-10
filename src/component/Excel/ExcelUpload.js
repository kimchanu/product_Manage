import { useEffect, useRef, useState } from "react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { formatRows, extractDetectedYear, readWorkbookRows } from './excelUploadModel';

function ExcelUpload({ setCsvData, onUploadInfo, onDetectedYear, disabled = false }) {
  const inputRef = useRef(null);
  const requestId = useRef(0);
  useEffect(() => () => { requestId.current += 1; }, []);
  const [parsedData, setParsedData] = useState([]);
  const [fileName, setFileName] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const applyParsedRows = (rows, uploadedFileName, currentRequest) => {
    if (currentRequest !== requestId.current) return;
    const formattedData = formatRows(rows);
    const detectedYear = extractDetectedYear(rows, uploadedFileName);

    if (formattedData.length === 0) {
      throw new Error("업로드할 자재 데이터가 없습니다.");
    }

    setCsvData(formattedData);
    setParsedData(formattedData);
    onUploadInfo?.({
      fileName: uploadedFileName,
      rowCount: formattedData.length,
      detectedYear,
      inputTotal: formattedData.reduce(
        (sum, item) => sum + item.inputCarryover + item.monthlyInputs.reduce((total, value) => total + value, 0),
        0
      ),
      outputTotal: formattedData.reduce(
        (sum, item) => sum + item.outputCarryover + item.monthlyOutputs.reduce((total, value) => total + value, 0),
        0
      ),
    });

    if (detectedYear) {
      onDetectedYear?.(detectedYear);
    }
  };

  const parseExcelFile = async (file, currentRequest) => {
    const arrayBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: "array", cellDates: true });
    applyParsedRows(readWorkbookRows(workbook), file.name, currentRequest);
  };

  const parseCsvFile = (file, currentRequest) =>
    new Promise((resolve, reject) => {
      Papa.parse(file, {
        header: false,
        skipEmptyLines: false,
        complete: (result) => {
          try {
            if (result.errors.length) throw new Error('CSV 형식 오류: ' + result.errors[0].message);
            applyParsedRows(result.data, file.name, currentRequest);
            resolve();
          } catch (error) {
            reject(error);
          }
        },
        error: reject,
      });
    });

  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file || disabled || isParsing) return;
    const currentRequest = ++requestId.current;
    event.target.value = '';

    setIsParsing(true);
    setErrorMessage("");
    setFileName(file.name);
    setCsvData([]);
    setParsedData([]);
    onUploadInfo?.(null);

    try {
      if (file.name.toLowerCase().endsWith(".csv")) {
        await parseCsvFile(file, currentRequest);
      } else if (/\.xlsx?$/i.test(file.name)) {
        await parseExcelFile(file, currentRequest);
      } else {
        throw new Error("지원 형식은 .xlsx, .xls, .csv입니다.");
      }
    } catch (error) {
      console.error("파일 파싱 오류:", error);
      if (currentRequest === requestId.current) setErrorMessage(error.message || "파일을 읽는 중 오류가 발생했습니다.");
    } finally {
      if (currentRequest === requestId.current) setIsParsing(false);
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        disabled={disabled || isParsing}
        onChange={handleFileUpload}
        className="hidden"
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || isParsing}
        className="w-full rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center transition hover:border-blue-400 hover:bg-blue-50 disabled:cursor-wait disabled:opacity-60"
      >
        <span className="block text-base font-semibold text-slate-700">
          {isParsing ? "파일을 분석하고 있습니다..." : "엑셀 또는 CSV 파일 선택"}
        </span>
        <span className="mt-2 block text-sm text-slate-500">
          {fileName || "지원 형식: .xlsx, .xls, .csv"}
        </span>
      </button>

      {errorMessage && (
        <p className="mt-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</p>
      )}

      {parsedData.length > 0 && (
        <div className="mt-6 overflow-hidden rounded-xl border border-slate-200">
          <div className="flex items-center justify-between bg-slate-50 px-4 py-3">
            <h3 className="font-semibold text-slate-800">자재 미리보기</h3>
            <span className="text-sm text-slate-500">상위 10건</span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-white text-left text-slate-500">
                <tr>
                  <th className="px-4 py-3">자재코드</th>
                  <th className="px-4 py-3">품명</th>
                  <th className="px-4 py-3">규격</th>
                  <th className="px-4 py-3 text-right">이월 입고</th>
                  <th className="px-4 py-3 text-right">이월 출고</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedData.slice(0, 10).map((row) => (
                  <tr key={row.id} className="text-slate-700">
                    <td className="whitespace-nowrap px-4 py-3">{row.자재코드 || "-"}</td>
                    <td className="whitespace-nowrap px-4 py-3">{row.품명 || "-"}</td>
                    <td className="max-w-xs truncate px-4 py-3">{row.규격 || "-"}</td>
                    <td className="px-4 py-3 text-right">{row.inputCarryover.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{row.outputCarryover.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default ExcelUpload;
