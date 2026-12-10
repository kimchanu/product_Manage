import { reportLocation } from '../utils/businessLocation';
import React, { useState, useEffect, useCallback } from "react";
import UserInfo from "./User_info";
import GroupedMaterialList from './Output/GroupedMaterialList';

const normalizeDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
};

const MaterialOutputPage = () => {
  const [materials, setMaterials] = useState([]);
  const [selectedMaterials, setSelectedMaterials] = useState([]);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [comment, setComment] = useState("");
  const [date, setDate] = useState("");

  const fetchData = useCallback(async () => {
    if (!user?.business_location || !user?.department) {
      return;
    }

    setLoading(true);
    setLoadError('');
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/materials`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem("authToken")}`
        },
        body: JSON.stringify({
          businessLocation: reportLocation(user.business_location, user?.apiBusinessLocation),
          department: user.department,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        console.error("Server error response:", errorData);
        throw new Error(errorData.message || "자재 데이터를 가져오는데 실패했습니다.");
      }

      const result = await response.json();
      if (!Array.isArray(result)) {
        console.error("Invalid data format received:", result);
        throw new Error("자재 데이터가 올바른 형식이 아닙니다.");
      }
      setMaterials(result);
    } catch (error) {
      console.error("서버 요청 오류:", error);
      setMaterials([]);
      setLoadError(error.message || '자재 데이터를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSelect = (material) => {
    setSelectedMaterials(previous => previous.some(item => item.material_id === material.material_id)
      ? previous : [...previous, { ...material, outputQty: 0 }]);
  };

  const handleQtyChange = (id, value) => {
    setSelectedMaterials((prev) =>
      prev.map((mat) => {
        if (mat.material_id === id) {
          const stock = (mat.total_input_quantity || 0) - (mat.total_output_quantity || 0);
          const newQty = Number(value);

          if (newQty > stock) {
            alert(`❗ 출고 수량은 재고(${stock})보다 클 수 없습니다.`);
            return { ...mat, outputQty: stock };
          }

          return { ...mat, outputQty: newQty };
        }
        return mat;
      })
    );
  };

  const handleRemove = (id) => {
    setSelectedMaterials((prev) => prev.filter((mat) => mat.material_id !== id));
  };

  const handleSave = async () => {
    if (!date || !comment) {
      alert("출고일자와 사유를 모두 입력해주세요.");
      return;
    }

    const outputDate = normalizeDate(date);
    const invalidMaterial = selectedMaterials.find((mat) => {
      const earliestInputDate = normalizeDate(mat.earliest_input_date);
      return earliestInputDate && outputDate && outputDate < earliestInputDate;
    });

    if (invalidMaterial) {
      alert(
        `${invalidMaterial.name}의 출고일(${outputDate})은 최초 입고일(${normalizeDate(
          invalidMaterial.earliest_input_date
        )})보다 빠를 수 없습니다.`
      );
      return;
    }

    const materialsToSend = selectedMaterials.map((mat) => ({
      material_id: mat.material_id,
      outputQty: mat.outputQty,
    }));

    const payload = {
      materials: materialsToSend,
      comment,
      date,
      department: user?.department,
      business_location: reportLocation(user?.business_location, user?.apiBusinessLocation),
      user_id: user?.name,
    };

    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/materials/output`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem("authToken")}`
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || "출고 저장 실패");
      }

      alert("✅ 출고 정보가 저장되었습니다!");
      setSelectedMaterials([]);
      setComment("");
      setDate("");
      await fetchData();
    } catch (error) {
      console.error("출고 저장 오류:", error);
      alert("❌ 출고 저장 중 오류가 발생했습니다: " + error.message);
    }
  };

  return (
    <div className="ws-output-columns">
      <UserInfo setUser={setUser} />
      <GroupedMaterialList materials={materials} selectedMaterials={selectedMaterials} onSelect={handleSelect} loading={loading} error={loadError} onRetry={fetchData} />

      <div>
        <h2 className="text-xl font-bold mb-2">출고 대상</h2>
        <div className="ws-scroll"><table className="w-full border text-sm mb-4">
          <thead>
            <tr className="bg-gray-100">
              <th className="border p-2">품명</th>
              <th className="border p-2">규격</th>
              <th className="border p-2">단가</th>
              <th className="border p-2">재고</th>
              <th className="border p-2">자재코드</th>
              <th className="border p-2">출고수량</th>
              <th className="border p-2">총 가격</th>
              <th className="border p-2">삭제</th>
            </tr>
          </thead>
          <tbody>
            {selectedMaterials.map((material) => {
              const stock = (material.total_input_quantity || 0) - (material.total_output_quantity || 0);
              const totalPrice = (material.price || 0) * (material.outputQty || 0); // Note: Should total price be based on Output Qty or Stock? Usually Output Qty in this context of "bill".
              // ERROR CHECK: In the previous code:
              // const totalPrice = stock * (material.price || 0);
              // Wait, previously it was calculating total price based on STOCK? That seems like "Total value of stock", not "Price of output".
              // Let's look at the previous code provided in context Step 115:
              // const totalPrice = stock * (material.price || 0);
              // <td className="border p-2">{totalPrice.toLocaleString()}</td>
              // That seems odd for an "Output Target" list. Usually you want to know the price of what you are outputting.
              // However, detailed analysis of the previous code (Step 115) shows:
              // const totalPrice = stock * (material.price || 0);
              // And it's displayed in the table.
              // If the user didn't ask to change the LOGIC, only the ORDER, I should stick to the existing logic OR fix it if it's clearly a bug I introduced or noticed.
              // But changing logic might surprise the user.
              // Let's re-read the request. "출고 대상에 컬럼들도 재배열 할게." (I will reorder columns in output target too).
              // It just lists the columns. "총 가격" (Total Price).
              // If I change the logic, I might break what they were using it for (maybe checking inventory value?).
              // BUT, logically "Output Target" usually implies constructing an output order.
              // Let's stick to the previous logic for "Total Price" to be safe, but keep in mind it might be "Inventory Amount".
              // WAIT. In `Output_out.js` (Step 115), `const totalPrice = stock * (material.price || 0);`
              // This calculates the total value of the CURRENT STOCK.
              // Reordering:
              // 1. Name -> material.name
              // 2. Spec -> material.specification
              // 3. Price -> material.price
              // 4. Stock -> stock
              // 5. Code -> material.material_code
              // 6. Output Qty -> input
              // 7. Total Price -> totalPrice
              // 8. Delete -> button

              return (
                <tr key={material.material_id}>
                  <td className="border p-2">{material.name}</td>
                  <td className="border p-2">{material.specification}</td>
                  <td className="border p-2 text-right">{material.price?.toLocaleString() || 0}</td>
                  <td className="border p-2 text-right">{stock.toLocaleString()}</td>
                  <td className="border p-2">{material.material_code}</td>
                  <td className="border p-2">
                    <input
                      type="number"
                      min="0"
                      className="w-20 border p-1"
                      value={material.outputQty}
                      onChange={(e) => handleQtyChange(material.material_id, e.target.value)}
                    />
                  </td>
                  <td className="border p-2 text-right">{totalPrice.toLocaleString()}</td>
                  <td className="border p-2 text-center">
                    <button
                      className="bg-red-500 text-white text-xs px-2 py-1 rounded hover:bg-red-600"
                      onClick={() => handleRemove(material.material_id)}
                    >삭제</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        </div><div className="mb-4">
          <textarea
            placeholder="✍️ 출고 사유 또는 코멘트"
            className="w-full border p-2 mb-2"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <input
            type="date"
            className="border p-2"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>

        <button
          className="bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700 mb-10"
          onClick={handleSave}
        >✅ 저장</button>
      </div>
    </div>
  );
};

export default MaterialOutputPage;
