/**
 * Harness Phase 2: dùng lại serverHarness của Phase 1 và giả lập thêm các model
 * tiền/đơn hàng (Settings, PaymentSession, Revenue, UserNotification, Product).
 * `new Model(...).save()` chạy validate thật của schema rồi ghi vào kho giả lập.
 */
const mongoose = require('mongoose');
const base = require('../phase1/serverHarness');
const { patchModel } = require('../phase1/fakeModel');

const Settings = require('../../models/Settings');
const PaymentSession = require('../../models/PaymentSession');
const { Product, Post } = require('../../models/Product');

const fakes = base.fakes;
fakes.Settings = patchModel(Settings);
fakes.GlobalSetting = fakes.Settings;
for (const k of Object.keys(fakes.Settings)) {
  if (typeof Settings[k] === 'function' && Settings.GlobalSetting) Settings.GlobalSetting[k] = Settings[k];
}
fakes.PaymentSession = patchModel(PaymentSession);
fakes.Revenue = patchModel(mongoose.model('Revenue'));
fakes.UserNotification = patchModel(mongoose.model('UserNotification'));

// Product và Post cùng collection 'posts' -> dùng chung một kho giả lập
for (const k of ['findById', 'findOne', 'find', 'exists', 'countDocuments', 'create', 'findOneAndUpdate',
  'findByIdAndUpdate', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'findByIdAndDelete', 'aggregate']) {
  Product[k] = Post[k];
}

function patchDocSave(Model, fake) {
  Model.prototype.save = async function save() {
    await this.validate();
    const obj = this.toObject({ depopulate: true });
    obj._id = String(obj._id);
    const existing = fake.raw(obj._id);
    fake.seed(existing ? { ...existing, ...obj } : obj);
    this.isNew = false;
    return this;
  };
}
patchDocSave(Post, fakes.Post);
patchDocSave(Product, fakes.Post);
patchDocSave(base.models.Order, fakes.Order);
patchDocSave(base.models.Transaction, fakes.Transaction);
patchDocSave(PaymentSession, fakes.PaymentSession);
patchDocSave(Settings, fakes.Settings);
patchDocSave(mongoose.model('Revenue'), fakes.Revenue);

function resetAll() {
  const seen = new Set();
  Object.values(fakes).forEach((f) => { if (!seen.has(f)) { seen.add(f); f.reset(); } });
}

module.exports = { ...base, fakes, resetAll, models: { ...base.models, Settings, PaymentSession, Product } };
