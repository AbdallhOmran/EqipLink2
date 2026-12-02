export function fail(response, status, message) {
  return response.status(status).json({ error: message });
}
