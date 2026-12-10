import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const files = [
  'layout/WorkspaceLayout.css', 'layout/Header.css', 'layout/Side_Bar.css', 'layout/Footer.css',
  'component/WorkspaceDialog.css', 'component/Statistics/Statistics.css', 'component/Portal/PersonalPortal.css',
  'component/Approval/ApprovalWorkspace.css', 'component/Output/GroupedMaterialList.css', 'page/Budget.css', 'page/Funding.css',
];
test('larger typography tokens apply only to screens, preserving print fallback sizes', () => {
  const root = postcss.parse(read('index.css'));
  const sizes = new Map();
  root.walkDecls(/^--ui-font-/, declaration => {
    sizes.set(declaration.prop, declaration.value);
    let node = declaration.parent;
    const media = [];
    while (node) { if (node.type === 'atrule' && node.name === 'media') media.push(node.params); node = node.parent; }
    expect(media).toContain('screen');
  });
  for (let n = 9; n <= 18; n++) expect(sizes.get(`--ui-font-${n}`)).toBe(`${n + 2}px`);
});
test.each(files)('%s uses shared screen sizes and preserves the original numeric fallback', file => {
  const root = postcss.parse(read(file));
  root.walkDecls('font-size', declaration => {
    const match = declaration.value.match(/^var\(--ui-font-(\d+),\s*(\d+)px\)/);
    if (match) expect(match[1]).toBe(match[2]);
    expect(declaration.value).not.toMatch(/^(9|1[0-8])px$/);
  });
});
