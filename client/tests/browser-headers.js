export function browserHeaders(url) {
  return {
    'Access-Control-Allow-Origin': new URL(url).origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
  }
}
