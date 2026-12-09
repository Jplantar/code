'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const config = require('../config');

fs.mkdirSync(config.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  }
});

function fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  const allowedExt = config.upload.allowedExtensions.includes(ext);
  const allowedMime = config.upload.allowedMimeTypes.includes(file.mimetype);

  if (!allowedExt || !allowedMime) {
    return cb(new Error('Only PDF, JPG, PNG or WEBP files are allowed.'));
  }
  return cb(null, true);
}

const uploadCertificate = multer({
  storage,
  fileFilter,
  limits: { fileSize: config.upload.maxBytes, files: 1 }
}).single('certificate_file');

/** Multer wrapper that turns upload errors into friendly flash messages. */
function certificateUpload(req, res, next) {
  uploadCertificate(req, res, (error) => {
    if (!error) return next();
    req.uploadError = error.code === 'LIMIT_FILE_SIZE'
      ? 'The certificate file is too large. Maximum size is 5 MB.'
      : error.message || 'The certificate file could not be uploaded.';
    return next();
  });
}

function removeUploadedFile(fileName) {
  if (!fileName) return;
  const safeName = path.basename(fileName);
  const fullPath = path.join(config.uploadDir, safeName);
  fs.promises.unlink(fullPath).catch(() => { /* file may already be gone */ });
}

function uploadPath(fileName) {
  return path.join(config.uploadDir, path.basename(fileName));
}

module.exports = { certificateUpload, removeUploadedFile, uploadPath };
