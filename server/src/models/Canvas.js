// Canvas (phase C): a long piece of writing or code opened beside the chat, edited by hand or by
// asking the AI to change a selected part. Earlier versions are kept for undo (last 20).
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const canvasSchema = new mongoose.Schema(
  {
    owner: { type: ObjectId, ref: 'User', required: true },
    conversation: { type: ObjectId, ref: 'Conversation', required: true },
    title: { type: String, trim: true, maxlength: 120, default: 'Untitled' },
    kind: { type: String, enum: ['text', 'code'], default: 'text' },
    language: { type: String, trim: true, maxlength: 30, default: '' },
    content: { type: String, maxlength: 100_000, default: '' },
    history: {
      type: [new mongoose.Schema({
        content: { type: String, maxlength: 100_000 },
        note: { type: String, maxlength: 200, default: '' },
        at: { type: Date, default: Date.now },
      }, { _id: false })],
      default: [],
    },
  },
  { timestamps: true },
);
canvasSchema.index({ conversation: 1, owner: 1, updatedAt: -1 });

export const Canvas = mongoose.model('Canvas', canvasSchema);
