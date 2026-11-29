/**
 * Mô hình Mongoose giả lập trong bộ nhớ cho test Phase 1.
 * Hỗ trợ đủ các truy vấn mà các route được sửa ở Phase 1 dùng tới, kể cả
 * findOneAndUpdate có điều kiện (để kiểm tra tính nguyên tử khi chạy song song).
 */
const mongoose = require('mongoose');

let counter = 0;
function newId() {
  counter += 1;
  return new mongoose.Types.ObjectId().toString();
}

function norm(v) {
  if (v && typeof v === 'object' && (v._bsontype === 'ObjectId' || v instanceof mongoose.Types.ObjectId)) return String(v);
  return v;
}

function getPath(doc, path) {
  return path.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), doc);
}

function eq(a, b) {
  a = norm(a); b = norm(b);
  if (Array.isArray(a)) return a.some((x) => eq(x, b));
  if (a && typeof a === 'object' && b && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return String(a) === String(b) && (a === undefined) === (b === undefined) && (a === null) === (b === null);
}

function matchCond(value, cond) {
  if (cond instanceof RegExp) return typeof value === 'string' && cond.test(value);
  if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof mongoose.Types.ObjectId) && Object.keys(cond).some((k) => k.startsWith('$'))) {
    return Object.entries(cond).every(([op, arg]) => {
      switch (op) {
        case '$gte': return value >= arg;
        case '$gt': return value > arg;
        case '$lte': return value <= arg;
        case '$lt': return value < arg;
        case '$ne': return !eq(value, arg);
        case '$in': return arg.some((a) => eq(value, a));
        case '$nin': return !arg.some((a) => eq(value, a));
        case '$exists': return (value !== undefined) === Boolean(arg);
        case '$regex': return new RegExp(arg, cond.$options || '').test(String(value ?? ''));
        case '$options': return true;
        default: throw new Error(`fakeModel: unsupported operator ${op}`);
      }
    });
  }
  if (cond === undefined) return value === undefined;
  return eq(value, cond);
}

function matches(doc, filter = {}) {
  return Object.entries(filter || {}).every(([key, cond]) => {
    if (key === '$or') return cond.some((f) => matches(doc, f));
    if (key === '$and') return cond.every((f) => matches(doc, f));
    return matchCond(getPath(doc, key), cond);
  });
}

function applyUpdate(doc, update) {
  const hasOps = Object.keys(update).some((k) => k.startsWith('$'));
  const ops = hasOps ? update : { $set: update };
  for (const [op, fields] of Object.entries(ops)) {
    for (const [k, v] of Object.entries(fields || {})) {
      if (op === '$set') doc[k] = v;
      else if (op === '$inc') doc[k] = (doc[k] || 0) + v;
      else if (op === '$unset') delete doc[k];
      else if (op === '$push') (doc[k] = doc[k] || []).push(v);
      else if (op === '$pull') doc[k] = (doc[k] || []).filter((x) => !(typeof v === 'object' && !(v instanceof mongoose.Types.ObjectId) ? matches(x, v) : eq(x, v)));
      else if (op === '$setOnInsert') { /* bỏ qua */ } else throw new Error(`fakeModel: unsupported update ${op}`);
    }
  }
  return doc;
}

function applySelect(obj, select) {
  if (!select || typeof select !== 'string') return obj;
  const parts = select.split(/\s+/).filter(Boolean);
  const excludes = parts.filter((p) => p.startsWith('-')).map((p) => p.slice(1));
  const includes = parts.filter((p) => !p.startsWith('-') && !p.startsWith('+'));
  let out = { ...obj };
  if (includes.length) {
    out = { _id: obj._id };
    for (const f of includes) if (f in obj) out[f] = obj[f];
  }
  for (const f of excludes) delete out[f];
  return out;
}

function createFakeModel(name, { hidden = [] } = {}) {
  const store = new Map();

  function wrap(raw, select) {
    if (!raw) return null;
    let view = { ...raw };
    const forced = typeof select === 'string' ? select.split(/\s+/).filter((p) => p.startsWith('+')).map((p) => p.slice(1)) : [];
    for (const h of hidden) if (!forced.includes(h)) delete view[h];
    view = applySelect(view, select);
    const doc = { ...view };
    Object.defineProperty(doc, 'save', {
      enumerable: false,
      value: async () => {
        const current = store.get(String(raw._id));
        const plain = { ...doc };
        store.set(String(raw._id), { ...current, ...plain });
        return doc;
      }
    });
    Object.defineProperty(doc, 'toObject', { enumerable: false, value: () => ({ ...doc }) });
    Object.defineProperty(doc, 'toJSON', { enumerable: false, value: () => ({ ...doc }) });
    Object.defineProperty(doc, 'equals', { enumerable: false, value: (o) => String(o) === String(doc._id) });
    return doc;
  }

  function query(exec) {
    let select;
    let sortSpec;
    let limitN;
    const q = {
      select(s) { select = s; return q; },
      populate() { return q; },
      sort(s) { sortSpec = s; return q; },
      limit(n) { limitN = n; return q; },
      skip() { return q; },
      session() { return q; },
      lean() { return q; },
      exec() { return run(); },
      then(res, rej) { return run().then(res, rej); },
      catch(rej) { return run().catch(rej); }
    };
    async function run() {
      await Promise.resolve();
      let result = exec();
      if (Array.isArray(result)) {
        if (sortSpec && typeof sortSpec === 'object') {
          const [[k, dir]] = Object.entries(sortSpec);
          result = [...result].sort((a, b) => (a[k] > b[k] ? dir : -dir));
        }
        if (limitN) result = result.slice(0, limitN);
        return result.map((r) => wrap(r, select));
      }
      return wrap(result, select);
    }
    return q;
  }

  const findRaw = (filter) => [...store.values()].filter((d) => matches(d, filter));

  const Model = {
    modelName: name,
    _store: store,
    reset() { store.clear(); },
    seed(doc) {
      const _id = String(doc._id || newId());
      const raw = { ...doc, _id };
      store.set(_id, raw);
      return raw;
    },
    raw(id) { return store.get(String(id)); },
    all() { return [...store.values()]; },
    findById: jest.fn((id) => query(() => store.get(String(id)) || null)),
    findOne: jest.fn((filter) => query(() => findRaw(filter)[0] || null)),
    find: jest.fn((filter) => query(() => findRaw(filter))),
    exists: jest.fn(async (filter) => (findRaw(filter)[0] ? { _id: findRaw(filter)[0]._id } : null)),
    countDocuments: jest.fn(async (filter) => findRaw(filter).length),
    create: jest.fn(async (data) => {
      const raw = Model.seed({ createdAt: new Date(), ...data });
      return wrap(raw);
    }),
    findOneAndUpdate: jest.fn((filter, update, opts = {}) => query(() => {
      const target = findRaw(filter)[0];
      if (!target) return null;
      const before = { ...target };
      applyUpdate(target, update);
      return (opts.new || opts.returnDocument === 'after') ? target : before;
    })),
    findByIdAndUpdate: jest.fn((id, update, opts = {}) => Model.findOneAndUpdate({ _id: String(id) }, update, opts)),
    updateOne: jest.fn(async (filter, update) => {
      const target = findRaw(filter)[0];
      if (target) applyUpdate(target, update);
      return { matchedCount: target ? 1 : 0, modifiedCount: target ? 1 : 0 };
    }),
    updateMany: jest.fn(async (filter, update) => {
      const targets = findRaw(filter);
      targets.forEach((t) => applyUpdate(t, update));
      return { matchedCount: targets.length, modifiedCount: targets.length };
    }),
    deleteOne: jest.fn(async (filter) => {
      const t = findRaw(filter)[0];
      if (t) store.delete(String(t._id));
      return { deletedCount: t ? 1 : 0 };
    }),
    deleteMany: jest.fn(async (filter) => {
      const ts = findRaw(filter);
      ts.forEach((t) => store.delete(String(t._id)));
      return { deletedCount: ts.length };
    }),
    findByIdAndDelete: jest.fn((id) => query(() => {
      const t = store.get(String(id));
      if (t) store.delete(String(id));
      return t || null;
    })),
    aggregate: jest.fn(async () => [])
  };
  return Model;
}

module.exports = { createFakeModel, matches, newId };

const PATCHABLE = ['findById', 'findOne', 'find', 'exists', 'countDocuments', 'create', 'findOneAndUpdate',
  'findByIdAndUpdate', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'findByIdAndDelete', 'aggregate'];

/** Gắn các hàm giả lập lên một model Mongoose thật (giữ nguyên object để mọi nơi require đều thấy). */
function patchModel(RealModel, opts) {
  const fake = createFakeModel(RealModel.modelName, opts);
  for (const k of PATCHABLE) RealModel[k] = fake[k];
  RealModel.__fake = fake;
  return fake;
}

module.exports.patchModel = patchModel;
