import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64Ascii(value) {
  let output = '';
  for (let i = 0; i < value.length; i += 3) {
    const a = value.charCodeAt(i), b = value.charCodeAt(i + 1) || 0, c = value.charCodeAt(i + 2) || 0;
    const bits = (a << 16) | (b << 8) | c;
    output += alphabet[(bits >> 18) & 63] + alphabet[(bits >> 12) & 63] + (i + 1 < value.length ? alphabet[(bits >> 6) & 63] : '=') + (i + 2 < value.length ? alphabet[bits & 63] : '=');
  }
  return output;
}
export async function exportPdfFile(pdf, filename, title) {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    const link = document.createElement('a');
    try {
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return;
  }
  const directory = FileSystem.documentDirectory || FileSystem.cacheDirectory;
  if (!directory) throw new Error('Device storage is unavailable.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('File sharing is unavailable on this device.');
  const uri = `${directory}${filename}`;
  await FileSystem.writeAsStringAsync(uri, base64Ascii(pdf), { encoding: 'base64' });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: '.pdf', dialogTitle: title });
}
