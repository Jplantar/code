'use strict';

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { all, get, run } = require('../db');
const { certificateSchema, validate } = require('../lib/validation');
const {
  listCertificates,
  getCertificate,
  normaliseCertificateFilters,
  listTags,
  trainerOptions
} = require('../lib/queries');
const { paginate, parsePage, queryString } = require('../lib/pagination');
const { certificateUpload, removeUploadedFile, uploadPath } = require('../lib/uploads');
const { verifyCsrfMultipart } = require('../lib/csrf');
const { setFlash } = require('../lib/flash');
const { computeStatus } = require('../lib/status');

const router = express.Router();

function parseId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function formData(overrides = {}) {
  return {
    trainers: trainerOptions(),
    categories: listTags(),
    errors: {},
    ...overrides
  };
}

function crossFieldErrors(data) {
  const errors = {};
  if (data.expiration_date < data.issue_date) {
    errors.expiration_date = 'Expiration date cannot be earlier than the issue date.';
  }
  if (!get('SELECT id FROM trainers WHERE id = :id', { id: data.trainer_id })) {
    errors.trainer_id = 'The selected trainer no longer exists.';
  }
  if (!get('SELECT id FROM certificate_categories WHERE id = :id', { id: data.category_id })) {
    errors.category_id = 'The selected category no longer exists.';
  }
  return errors;
}

function certificateNumberTaken(number, excludeId = null) {
  return Boolean(get(
    `SELECT id FROM certificates WHERE certificate_number = :number COLLATE NOCASE ${excludeId ? 'AND id <> :exclude_id' : ''}`,
    excludeId ? { number, exclude_id: excludeId } : { number }
  ));
}

router.get('/', (req, res) => {
  const filters = normaliseCertificateFilters(req.query);
  const page = parsePage(req.query.page);
  const sort = ['expiration_asc', 'expiration_desc', 'newest', 'name', 'category'].includes(req.query.sort)
    ? req.query.sort
    : 'newest';

  const { rows, total } = listCertificates(filters, { sort, limit: 10, offset: (page - 1) * 10 });
  const pagination = paginate(total, page, 10);

  res.render('certificates/index', {
    pageTitle: 'Certificate Management',
    activeNav: 'certificates',
    certificates: rows,
    filters,
    sort,
    pagination,
    paginationQuery: queryString({ ...filters, sort }),
    categories: listTags(),
    trainers: trainerOptions()
  });
});

router.get('/new', (req, res) => {
  const preselectedTrainer = Number.parseInt(req.query.trainer_id, 10);
  const today = new Date();
  const issueDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  res.render('certificates/form', formData({
    pageTitle: 'Add Certificate',
    activeNav: 'certificates',
    mode: 'create',
    certificate: {
      trainer_id: Number.isInteger(preselectedTrainer) ? preselectedTrainer : '',
      category_id: '',
      certificate_number: '',
      issue_date: issueDate,
      expiration_date: '',
      notes: ''
    }
  }));
});

router.post('/', certificateUpload, verifyCsrfMultipart, (req, res, next) => {
  const body = req.body || {};

  if (req.uploadError) {
    if (req.file) removeUploadedFile(req.file.filename);
    return res.status(422).render('certificates/form', formData({
      pageTitle: 'Add Certificate',
      activeNav: 'certificates',
      mode: 'create',
      certificate: { ...body },
      errors: { certificate_file: req.uploadError }
    }));
  }

  const validation = validate(certificateSchema, body);
  if (!validation.success) {
    if (req.file) removeUploadedFile(req.file.filename);
    return res.status(422).render('certificates/form', formData({
      pageTitle: 'Add Certificate',
      activeNav: 'certificates',
      mode: 'create',
      certificate: { ...body },
      errors: validation.errors
    }));
  }

  const data = validation.data;
  const errors = crossFieldErrors(data);
  if (certificateNumberTaken(data.certificate_number)) {
    errors.certificate_number = 'This certificate number is already registered.';
  }
  if (Object.keys(errors).length) {
    if (req.file) removeUploadedFile(req.file.filename);
    return res.status(422).render('certificates/form', formData({
      pageTitle: 'Add Certificate',
      activeNav: 'certificates',
      mode: 'create',
      certificate: { ...data },
      errors
    }));
  }

  try {
    const result = run(
      `INSERT INTO certificates
        (trainer_id, category_id, certificate_number, issue_date, expiration_date, notes,
         file_name, file_original_name, file_mime, file_size)
       VALUES
        (:trainer_id, :category_id, :certificate_number, :issue_date, :expiration_date, :notes,
         :file_name, :file_original_name, :file_mime, :file_size)`,
      {
        trainer_id: data.trainer_id,
        category_id: data.category_id,
        certificate_number: data.certificate_number,
        issue_date: data.issue_date,
        expiration_date: data.expiration_date,
        notes: data.notes || '',
        file_name: req.file ? req.file.filename : null,
        file_original_name: req.file ? req.file.originalname : null,
        file_mime: req.file ? req.file.mimetype : null,
        file_size: req.file ? req.file.size : null
      }
    );

    const status = computeStatus(data.expiration_date);
    setFlash(
      req,
      status === 'expired' ? 'warning' : 'success',
      `Certificate ${data.certificate_number} added successfully (status: ${status === 'expiring' ? 'expiring soon' : status}).`
    );
    return res.redirect(`/certificates/${result.lastInsertRowid}`);
  } catch (error) {
    if (req.file) removeUploadedFile(req.file.filename);
    if (String(error.message).includes('UNIQUE')) {
      return res.status(422).render('certificates/form', formData({
        pageTitle: 'Add Certificate',
        activeNav: 'certificates',
        mode: 'create',
        certificate: { ...data },
        errors: { certificate_number: 'This certificate number is already registered.' }
      }));
    }
    return next(error);
  }
});

router.get('/:id', (req, res) => {
  const id = parseId(req.params.id);
  const certificate = id ? getCertificate(id) : null;
  if (!certificate) return res.status(404).render('errors/404', { pageTitle: 'Certificate not found', currentPath: req.path });

  const notifications = all(
    `SELECT * FROM email_notifications WHERE certificate_id = :id ORDER BY created_at DESC, id DESC`,
    { id }
  );
  const otherCertificates = all(
    `SELECT id, certificate_number, expiration_date FROM certificates
     WHERE trainer_id = :trainer_id AND id <> :id
     ORDER BY date(expiration_date) DESC`,
    { trainer_id: certificate.trainer_id, id }
  );

  res.render('certificates/show', {
    pageTitle: `Certificate ${certificate.certificate_number}`,
    activeNav: 'certificates',
    certificate,
    notifications,
    otherCertificates
  });
});

router.get('/:id/edit', (req, res) => {
  const id = parseId(req.params.id);
  const certificate = id ? getCertificate(id) : null;
  if (!certificate) return res.status(404).render('errors/404', { pageTitle: 'Certificate not found', currentPath: req.path });

  res.render('certificates/form', formData({
    pageTitle: 'Edit Certificate',
    activeNav: 'certificates',
    mode: 'edit',
    certificate
  }));
});

router.post('/:id', certificateUpload, verifyCsrfMultipart, (req, res, next) => {
  const id = parseId(req.params.id);
  const existing = id ? getCertificate(id) : null;
  if (!existing) {
    if (req.file) removeUploadedFile(req.file.filename);
    return res.status(404).render('errors/404', { pageTitle: 'Certificate not found', currentPath: req.path });
  }

  const body = req.body || {};

  if (req.uploadError) {
    if (req.file) removeUploadedFile(req.file.filename);
    return res.status(422).render('certificates/form', formData({
      pageTitle: 'Edit Certificate',
      activeNav: 'certificates',
      mode: 'edit',
      certificate: { ...existing, ...body, id },
      errors: { certificate_file: req.uploadError }
    }));
  }

  const validation = validate(certificateSchema, body);
  if (!validation.success) {
    if (req.file) removeUploadedFile(req.file.filename);
    return res.status(422).render('certificates/form', formData({
      pageTitle: 'Edit Certificate',
      activeNav: 'certificates',
      mode: 'edit',
      certificate: { ...existing, ...body, id },
      errors: validation.errors
    }));
  }

  const data = validation.data;
  const errors = crossFieldErrors(data);
  if (certificateNumberTaken(data.certificate_number, id)) {
    errors.certificate_number = 'Another certificate already uses this number.';
  }
  if (Object.keys(errors).length) {
    if (req.file) removeUploadedFile(req.file.filename);
    return res.status(422).render('certificates/form', formData({
      pageTitle: 'Edit Certificate',
      activeNav: 'certificates',
      mode: 'edit',
      certificate: { ...existing, ...data, id },
      errors
    }));
  }

  const removeExisting = body.remove_file === '1';
  const keepExisting = !req.file && !removeExisting;

  try {
    run(
      `UPDATE certificates SET
         trainer_id = :trainer_id,
         category_id = :category_id,
         certificate_number = :certificate_number,
         issue_date = :issue_date,
         expiration_date = :expiration_date,
         notes = :notes,
         file_name = :file_name,
         file_original_name = :file_original_name,
         file_mime = :file_mime,
         file_size = :file_size,
         updated_at = datetime('now')
       WHERE id = :id`,
      {
        id,
        trainer_id: data.trainer_id,
        category_id: data.category_id,
        certificate_number: data.certificate_number,
        issue_date: data.issue_date,
        expiration_date: data.expiration_date,
        notes: data.notes || '',
        file_name: req.file ? req.file.filename : (keepExisting ? existing.file_name : null),
        file_original_name: req.file ? req.file.originalname : (keepExisting ? existing.file_original_name : null),
        file_mime: req.file ? req.file.mimetype : (keepExisting ? existing.file_mime : null),
        file_size: req.file ? req.file.size : (keepExisting ? existing.file_size : null)
      }
    );

    if ((req.file || removeExisting) && existing.file_name) {
      removeUploadedFile(existing.file_name);
    }

    setFlash(req, 'success', 'Certificate updated successfully.');
    return res.redirect(`/certificates/${id}`);
  } catch (error) {
    if (req.file) removeUploadedFile(req.file.filename);
    if (String(error.message).includes('UNIQUE')) {
      return res.status(422).render('certificates/form', formData({
        pageTitle: 'Edit Certificate',
        activeNav: 'certificates',
        mode: 'edit',
        certificate: { ...existing, ...data, id },
        errors: { certificate_number: 'Another certificate already uses this number.' }
      }));
    }
    return next(error);
  }
});

router.post('/:id/delete', (req, res) => {
  const id = parseId(req.params.id);
  const certificate = id ? getCertificate(id) : null;
  if (!certificate) return res.status(404).render('errors/404', { pageTitle: 'Certificate not found', currentPath: req.path });

  run('DELETE FROM certificates WHERE id = :id', { id });
  if (certificate.file_name) removeUploadedFile(certificate.file_name);

  setFlash(req, 'success', `Certificate ${certificate.certificate_number} deleted.`);
  res.redirect('/certificates');
});

router.get('/:id/file', (req, res, next) => {
  const id = parseId(req.params.id);
  const certificate = id ? getCertificate(id) : null;
  if (!certificate || !certificate.file_name) {
    return res.status(404).render('errors/404', { pageTitle: 'Certificate file not found', currentPath: req.path });
  }

  const filePath = uploadPath(certificate.file_name);
  if (!fs.existsSync(filePath)) {
    return res.status(404).render('errors/404', { pageTitle: 'Certificate file missing', currentPath: req.path });
  }

  const originalName = certificate.file_original_name || path.basename(certificate.file_name);
  const inline = req.query.inline === '1';

  if (inline) {
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(originalName)}`);
    return res.sendFile(filePath, (error) => { if (error && !res.headersSent) next(error); });
  }

  return res.download(filePath, originalName, (error) => {
    if (error && !res.headersSent) next(error);
  });
});

module.exports = router;
