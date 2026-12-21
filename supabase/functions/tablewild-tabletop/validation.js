export function requireMove(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}
