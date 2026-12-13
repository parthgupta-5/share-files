import { Schema, model } from 'mongoose'

const transferSchema = new Schema({
  _id: { type: String, required: true },
  code: { type: String, required: true, unique: true },
  slot: { type: Number, required: true, unique: true },
  filename: { type: String, required: true },
  size: { type: Number, required: true },
  mime: { type: String, required: true },
  storageKey: { type: String, required: true },
  ownerHash: { type: String, required: true },
  status: { type: String, enum: ['pending', 'uploading', 'uploaded', 'active', 'retired'], required: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  // A write can still be settling at R2 after a client disconnects.
  safeDeleteAt: { type: Date, default: Date.now },
  downloadCount: { type: Number, default: 0 }
}, { versionKey: false })
transferSchema.index({ expiresAt: 1 })
transferSchema.index({ status: 1, safeDeleteAt: 1 })
export const Transfer = model('Transfer', transferSchema)
