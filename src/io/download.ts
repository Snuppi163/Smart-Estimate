export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadCsv(rows: (string | number)[][], filename: string) {
  const encode = (value: string | number) => {
    let text = String(value);
    const first = [...text].find(char => char.charCodeAt(0) >= 32 && char.trim().length > 0);
    if (typeof value === 'string' && first && '=+@-'.includes(first)) text = "'" + text;
    return /[";\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  download(new Blob(['\uFEFF' + rows.map(row => row.map(encode).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), filename);
}
