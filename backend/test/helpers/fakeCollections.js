// Bộ giả lập tối thiểu API collection của driver MongoDB (find/sort/limit/toArray, countDocuments)
// để test productAnalyticsService mà không cần MongoDB thật.
function getPath(doc, path) {
  return path.split('.').reduce((v, k) => (v === null || v === undefined ? undefined : v[k]), doc);
}

function norm(v) {
  if (v instanceof Date) return v.getTime();
  if (v && typeof v === 'object' && typeof v.toHexString === 'function') return v.toHexString();
  return v;
}

function matchCond(value, cond) {
  if (cond && typeof cond === 'object' && !(cond instanceof Date) && typeof cond.toHexString !== 'function' && Object.keys(cond).some((k) => k.startsWith('$'))) {
    return Object.entries(cond).every(([op, arg]) => {
      const v = norm(value);
      switch (op) {
        case '$gte': return v !== undefined && v >= norm(arg);
        case '$gt': return v !== undefined && v > norm(arg);
        case '$lte': return v !== undefined && v <= norm(arg);
        case '$lt': return v !== undefined && v < norm(arg);
        case '$ne': return v !== norm(arg);
        case '$in': return arg.map(norm).includes(v);
        case '$nin': return !arg.map(norm).includes(v);
        case '$exists': return (value !== undefined) === Boolean(arg);
        default: throw new Error(`fakeCollections: unsupported operator ${op}`);
      }
    });
  }
  return norm(value) === norm(cond);
}

function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === '$or') return cond.some((f) => matches(doc, f));
    if (key === '$and') return cond.every((f) => matches(doc, f));
    return matchCond(getPath(doc, key), cond);
  });
}

function makeCollection(docs) {
  return {
    find(filter = {}) {
      let result = docs.filter((d) => matches(d, filter));
      const cursor = {
        sort(spec) {
          const [[field, dir]] = Object.entries(spec);
          result = [...result].sort((a, b) => {
            const x = norm(getPath(a, field));
            const y = norm(getPath(b, field));
            if (x === y) return 0;
            return (x > y ? 1 : -1) * (dir >= 0 ? 1 : -1);
          });
          return cursor;
        },
        limit(n) {
          result = result.slice(0, n);
          return cursor;
        },
        toArray: async () => result.map((d) => ({ ...d })),
      };
      return cursor;
    },
    countDocuments: async (filter = {}) => docs.filter((d) => matches(d, filter)).length,
  };
}

function makeGetCollection(store) {
  return (name) => makeCollection(store[name] || (store[name] = []));
}

module.exports = { makeGetCollection, matches };
