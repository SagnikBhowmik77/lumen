// Phase X: growth and business.
//   Widget: a chat box for someone's own website, answering with one of their personas and their own
//     documents; only the sites listed in `origins` may use it, and `dailyCap` limits visitors' messages
//     (which count against the owner's daily messages). WidgetDay: messages per day (no visitor data kept).
//   Payment: a Razorpay order and, once verified, its payment (TEST MODE unless the server allows live
//     keys). Amounts in paise.
//   Institution: a school / college / coaching centre: its teachers and its plan.
//   ClassGroup: a teacher's class: students who joined with the class code, and its group room.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const widgetSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, maxlength: 60, required: true },
  persona: { type: ObjectId, ref: 'Persona', default: null },
  documents: { type: [{ type: ObjectId, ref: 'Document' }], default: [] },
  origins: { type: [{ type: String, maxlength: 200 }], default: [] },
  greeting: { type: String, trim: true, maxlength: 200, default: '' },
  color: { type: String, match: /^#[0-9a-fA-F]{6}$/, default: '#f59e0b' },
  key: { type: String, required: true, unique: true },
  active: { type: Boolean, default: true },
  dailyCap: { type: Number, min: 1, max: 1000, default: 100 },
}, { timestamps: true });

const widgetDaySchema = new mongoose.Schema({
  widget: { type: ObjectId, ref: 'Widget', required: true },
  day: { type: String, required: true },
  messages: { type: Number, default: 0 },
});
widgetDaySchema.index({ widget: 1, day: 1 }, { unique: true });

const paymentSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  plan: { type: String, enum: ['pro', 'school'], required: true },
  institution: { type: ObjectId, ref: 'Institution', default: null },
  seats: { type: Number, default: 0 },
  orderId: { type: String, required: true, unique: true },
  paymentId: { type: String, default: null },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
  testMode: { type: Boolean, default: true },
  paidAt: { type: Date, default: null },
}, { timestamps: true });

const institutionSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, maxlength: 120, required: true },
  kind: { type: String, enum: ['school', 'college', 'coaching', 'other'], default: 'school' },
  teachers: { type: [{ type: ObjectId, ref: 'User' }], default: [] },
  teacherCode: { type: String, required: true, unique: true },
  planUntil: { type: Date, default: null },
  seats: { type: Number, default: 0 },
}, { timestamps: true });
institutionSchema.index({ teachers: 1 });

const classGroupSchema = new mongoose.Schema({
  institution: { type: ObjectId, ref: 'Institution', default: null },
  teacher: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, maxlength: 80, required: true },
  subject: { type: String, trim: true, maxlength: 80, default: '' },
  code: { type: String, required: true, unique: true },
  students: { type: [new mongoose.Schema({ user: { type: ObjectId, ref: 'User' }, joinedAt: Date }, { _id: false })], default: [] },
  chat: { type: ObjectId, ref: 'Conversation', default: null },
}, { timestamps: true });
classGroupSchema.index({ 'students.user': 1 });

export const Widget = mongoose.model('Widget', widgetSchema);
export const WidgetDay = mongoose.model('WidgetDay', widgetDaySchema);
export const Payment = mongoose.model('Payment', paymentSchema);
export const Institution = mongoose.model('Institution', institutionSchema);
export const ClassGroup = mongoose.model('ClassGroup', classGroupSchema);
