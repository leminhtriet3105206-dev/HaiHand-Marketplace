/** Lấy giá trị cookie từ header set-cookie của một response supertest. */
function cookieValue(res, name) {
  const list = [].concat(res.headers['set-cookie'] || []);
  for (const c of list) {
    const m = c.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    if (m) return decodeURIComponent(m[1]);
  }
  return '';
}
function cookieHeader(res, name) {
  return [].concat(res.headers['set-cookie'] || []).find((c) => c.startsWith(`${name}=`)) || '';
}
module.exports = { cookieValue, cookieHeader };
