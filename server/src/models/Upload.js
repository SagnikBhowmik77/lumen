// Images people send in a chat (phase C). Kept small (the app shrinks photos before sending) and
// stored in MongoDB so they can be shown again with the conversation. Images never attached to a
// sent message are removed after a day.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const uploadSchema = new mongoose.Schema(
  {
    owner: { type: ObjectId, ref: 'User', required: true },
    // The chat it was sent in (null until the message is sent).
    conversation: { type: ObjectId, ref: 'Conversation', default: null },
    name: { type: String, trim: true, maxlength: 120, default: 'image' },
    // Phase S: podcast audio (audio/wav) is kept here too.
    mime: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'audio/wav'], required: true },
    // Phase M: what it is for. Bot avatars and wallpapers stay; unsent chat images are cleaned up.
    // Phase S: 'podcast' (episode audio) and 'generated' (pictures made in the studio) are kept too.
    purpose: { type: String, enum: ['chat', 'avatar', 'wallpaper', 'podcast', 'generated', 'profile', 'banner'], default: 'chat' },
    size: { type: Number, min: 1, required: true },
    data: { type: Buffer, required: true, select: false },
  },
  { timestamps: true },
);
uploadSchema.index({ owner: 1, createdAt: -1 });
uploadSchema.index({ conversation: 1 });

export const Upload = mongoose.model('Upload', uploadSchema);
