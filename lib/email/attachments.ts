// Attachment safety: documents/images only. Executables, scripts,
// HTML and macro-enabled Office files are refused server-side
// regardless of what the client sends.
export const ALLOWED_ATTACH_EXT = new Set([
  "pdf", "png", "jpg", "jpeg", "gif", "webp", "txt", "csv",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods",
]);
export function attachmentAllowed(name: string): boolean {
  const ext = name.toLowerCase().split(".").pop() || "";
  return ALLOWED_ATTACH_EXT.has(ext);
}
