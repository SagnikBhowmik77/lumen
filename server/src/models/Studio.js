// Phase S: the studio (live and multimodal). Recordings (lectures / meetings → transcript, summary,
// action items; the audio itself is not kept), two-voice podcasts (audio kept as an Upload), video
// summaries with timestamps, live camera / screen / voice sessions (transcripts only), and
// pictures made with the person's own key.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const STATUS = ['processing', 'done', 'failed'];

const recordingSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, trim: true, maxlength: 120, default: 'Recording' },
  kind: { type: String, enum: ['lecture', 'meeting', 'other'], default: 'lecture' },
  seconds: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: STATUS, default: 'processing' },
  error: { type: String, maxlength: 300, default: '' },
  transcript: { type: String, maxlength: 400_000, default: '' },
  summary: { type: String, maxlength: 20_000, default: '' },
  actionItems: { type: [new mongoose.Schema({ text: { type: String, maxlength: 400 }, who: { type: String, maxlength: 80, default: '' }, when: { type: String, maxlength: 80, default: '' } }, { _id: false })], default: [] },
  chat: { type: ObjectId, ref: 'Conversation', default: null },
}, { timestamps: true });

const podcastSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, trim: true, maxlength: 120, default: 'Podcast' },
  language: { type: String, enum: ['en', 'bn', 'hi'], default: 'en' },
  source: {
    kind: { type: String, enum: ['document', 'chat', 'text'], required: true },
    id: { type: ObjectId, default: null },
    name: { type: String, maxlength: 120, default: '' },
  },
  hosts: { type: [new mongoose.Schema({ name: String, voice: String }, { _id: false })], default: [] },
  script: { type: [new mongoose.Schema({ speaker: { type: String, maxlength: 40 }, text: { type: String, maxlength: 1200 } }, { _id: false })], default: [] },
  status: { type: String, enum: ['writing', 'speaking', 'done', 'failed'], default: 'writing' },
  error: { type: String, maxlength: 300, default: '' },
  audio: { type: ObjectId, ref: 'Upload', default: null },
  seconds: { type: Number, min: 0, default: 0 },
}, { timestamps: true });

const videoSummarySchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, trim: true, maxlength: 160, default: 'Video' },
  source: {
    kind: { type: String, enum: ['youtube', 'file'], required: true },
    url: { type: String, maxlength: 300, default: '' },
    name: { type: String, maxlength: 120, default: '' },
  },
  language: { type: String, maxlength: 20, default: 'en' },
  status: { type: String, enum: STATUS, default: 'processing' },
  error: { type: String, maxlength: 300, default: '' },
  summary: { type: String, maxlength: 20_000, default: '' },
  chapters: { type: [new mongoose.Schema({ at: { type: Number, min: 0 }, title: { type: String, maxlength: 200 }, note: { type: String, maxlength: 600, default: '' } }, { _id: false })], default: [] },
  chat: { type: ObjectId, ref: 'Conversation', default: null },
}, { timestamps: true });

const liveSessionSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  mode: { type: String, enum: ['camera', 'screen', 'voice'], default: 'voice' },
  language: { type: String, maxlength: 10, default: 'en' },
  model: { type: String, maxlength: 80, default: '' },
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null },
  transcript: { type: [new mongoose.Schema({ role: { type: String, enum: ['user', 'assistant'] }, text: { type: String, maxlength: 4000 } }, { _id: false })], default: [] },
  chat: { type: ObjectId, ref: 'Conversation', default: null },
}, { timestamps: true });

const generatedImageSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  prompt: { type: String, maxlength: 2000, required: true },
  edited: { type: [ObjectId], default: [] }, // the pictures it started from, if any
  upload: { type: ObjectId, ref: 'Upload', required: true },
  model: { type: String, maxlength: 80, default: '' },
  note: { type: String, maxlength: 1000, default: '' },
}, { timestamps: true });

export const Recording = mongoose.model('Recording', recordingSchema);
export const Podcast = mongoose.model('Podcast', podcastSchema);
export const VideoSummary = mongoose.model('VideoSummary', videoSummarySchema);
export const LiveSession = mongoose.model('LiveSession', liveSessionSchema);
export const GeneratedImage = mongoose.model('GeneratedImage', generatedImageSchema);
