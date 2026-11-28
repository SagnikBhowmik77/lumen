// A poll inside an AI reply (phase D, also used by group rooms): one vote per person.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const pollSchema = new mongoose.Schema(
  {
    conversation: { type: ObjectId, ref: 'Conversation', required: true },
    message: { type: ObjectId, ref: 'Message', required: true },
    // Which poll in the reply (a reply could hold more than one).
    index: { type: Number, min: 0, required: true },
    question: { type: String, maxlength: 300, default: '' },
    options: {
      type: [new mongoose.Schema({
        text: { type: String, maxlength: 120, required: true },
        votes: { type: [{ type: ObjectId, ref: 'User' }], default: [] },
      }, { _id: false })],
      default: [],
    },
  },
  { timestamps: true },
);
pollSchema.index({ message: 1, index: 1 }, { unique: true });
pollSchema.index({ conversation: 1 });

export const Poll = mongoose.model('Poll', pollSchema);
