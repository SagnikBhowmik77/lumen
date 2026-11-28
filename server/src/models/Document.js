import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const DOCUMENT_STATUSES = ['processing', 'ready', 'failed'];

// An uploaded PDF (step 8). Only its extracted text is kept, split into chunks with embeddings;
// the original file is not stored, which keeps the free Atlas cluster small.
const documentSchema = new mongoose.Schema(
  {
    owner: { type: ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    // Phase C: PDF, Word (.docx), text / Markdown / CSV, or a photo of a page (read by the AI).
    kind: { type: String, enum: ['pdf', 'docx', 'text', 'image'], default: 'pdf' },
    size: { type: Number, min: 0, required: true },
    pages: { type: Number, min: 0, default: 0 },
    status: { type: String, enum: DOCUMENT_STATUSES, default: 'processing' },
    error: { type: String, maxlength: 300, default: null },
    chunkCount: { type: Number, min: 0, default: 0 },
    // Embedding model the chunks were made with; a different model means re-embedding.
    embeddingModel: { type: String, maxlength: 80, default: null },
    // Phase K: sha256 of the file, so answers about the same public file can be shared.
    contentHash: { type: String, default: null },
  },
  { timestamps: true },
);

documentSchema.index({ owner: 1, createdAt: -1 });

// A slice of a document's text (a few paragraphs) with the page it came from, for page citations.
const chunkSchema = new mongoose.Schema(
  {
    document: { type: ObjectId, ref: 'Document', required: true },
    owner: { type: ObjectId, ref: 'User', required: true },
    index: { type: Number, min: 0, required: true },
    page: { type: Number, min: 1, required: true },
    text: { type: String, required: true, maxlength: 6000 },
    embedding: { type: [Number], default: [] },
  },
  { timestamps: false },
);

chunkSchema.index({ document: 1, index: 1 }, { unique: true });
chunkSchema.index({ owner: 1 });

export const Document = mongoose.model('Document', documentSchema);
export const DocumentChunk = mongoose.model('DocumentChunk', chunkSchema);
