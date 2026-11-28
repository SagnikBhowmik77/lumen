import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// One fact Lumen remembers about a person across chats ("I'm vegetarian", "I study at KIIT").
// The person can see, edit and delete every one; source says where it came from.
const memorySchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 },
    // 'chat' = noticed by the AI in a conversation; 'manual' = typed in on the Memory page.
    source: { type: String, enum: ['chat', 'manual'], default: 'manual' },
    conversation: { type: ObjectId, ref: 'Conversation', default: null },
    message: { type: ObjectId, ref: 'Message', default: null },
    // Phase I: a memory that is only true for a while ("I have an exam on Friday") ends here.
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true },
);

memorySchema.index({ user: 1, createdAt: -1 });

export const Memory = mongoose.model('Memory', memorySchema);
