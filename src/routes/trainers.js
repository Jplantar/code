'use strict';

const express = require('express');
const { all, run } = require('../db');
const { trainerSchema, validate } = require('../lib/validation');
const { listTrainers, getTrainer, getTrainerByEmail, listCertificates, normaliseTrainerFilters } = require('../lib/queries');
const { paginate, parsePage, queryString } = require('../lib/pagination');
const { nextTrainerCode } = require('../lib/codes');
const { setFlash } = require('../lib/flash');
const { removeUploadedFile } = require('../lib/uploads');

const router = express.Router();

function parseId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

router.get('/', (req, res) => {
  const filters = normaliseTrainerFilters(req.query);
  const page = parsePage(req.query.page);
  const sort = ['newest', 'name', 'oldest'].includes(req.query.sort) ? req.query.sort : 'newest';

  const { rows, total } = listTrainers(filters, { sort, limit: 10, offset: (page - 1) * 10 });
  const pagination = paginate(total, page, 10);

  res.render('trainers/index', {
    pageTitle: 'Trainer Registration',
    activeNav: 'trainers',
    trainers: rows,
    filters,
    sort,
    pagination,
    paginationQuery: queryString({ search: filters.search, sort })
  });
});

router.get('/new', (req, res) => {
  res.render('trainers/form', {
    pageTitle: 'Register Trainer',
    activeNav: 'trainers',
    mode: 'create',
    trainer: { full_name: '', contact_number: '', email: '', address: '', notes: '' },
    errors: {}
  });
});

router.post('/', (req, res, next) => {
  const validation = validate(trainerSchema, req.body);
  if (!validation.success) {
    return res.status(422).render('trainers/form', {
      pageTitle: 'Register Trainer',
      activeNav: 'trainers',
      mode: 'create',
      trainer: { ...req.body },
      errors: validation.errors
    });
  }

  const data = validation.data;
  if (getTrainerByEmail(data.email)) {
    return res.status(422).render('trainers/form', {
      pageTitle: 'Register Trainer',
      activeNav: 'trainers',
      mode: 'create',
      trainer: { ...data },
      errors: { email: 'A trainer with this email address already exists.' }
    });
  }

  try {
    const trainerCode = nextTrainerCode();
    const result = run(
      `INSERT INTO trainers (trainer_code, full_name, contact_number, email, address, notes)
       VALUES (:trainer_code, :full_name, :contact_number, :email, :address, :notes)`,
      {
        trainer_code: trainerCode,
        full_name: data.full_name,
        contact_number: data.contact_number,
        email: data.email,
        address: data.address || '',
        notes: data.notes || ''
      }
    );

    setFlash(req, 'success', `Trainer registered successfully with ID ${trainerCode}. You can now add certificates.`);
    return res.redirect(`/trainers/${result.lastInsertRowid}`);
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) {
      return res.status(422).render('trainers/form', {
        pageTitle: 'Register Trainer',
        activeNav: 'trainers',
        mode: 'create',
        trainer: { ...data },
        errors: { email: 'A trainer with this email address already exists.' }
      });
    }
    return next(error);
  }
});

router.get('/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).render('errors/404', { pageTitle: 'Trainer not found', currentPath: req.path });

  const trainer = getTrainer(id);
  if (!trainer) return res.status(404).render('errors/404', { pageTitle: 'Trainer not found', currentPath: req.path });

  const { rows: certificates } = listCertificates({ trainer_id: id }, { sort: 'expiration_asc', limit: null });
  const notifications = all(
    `SELECT en.*, c.certificate_number, cat.name AS category_name
     FROM email_notifications en
     JOIN certificates c ON c.id = en.certificate_id
     JOIN certificate_categories cat ON cat.id = c.category_id
     WHERE c.trainer_id = :id
     ORDER BY en.created_at DESC, en.id DESC
     LIMIT 10`,
    { id }
  );

  res.render('trainers/show', {
    pageTitle: trainer.full_name,
    activeNav: 'trainers',
    trainer,
    certificates,
    notifications
  });
});

router.get('/:id/edit', (req, res) => {
  const id = parseId(req.params.id);
  const trainer = id ? getTrainer(id) : null;
  if (!trainer) return res.status(404).render('errors/404', { pageTitle: 'Trainer not found', currentPath: req.path });

  res.render('trainers/form', {
    pageTitle: 'Edit Trainer',
    activeNav: 'trainers',
    mode: 'edit',
    trainer,
    errors: {}
  });
});

router.post('/:id', (req, res, next) => {
  const id = parseId(req.params.id);
  const existing = id ? getTrainer(id) : null;
  if (!existing) return res.status(404).render('errors/404', { pageTitle: 'Trainer not found', currentPath: req.path });

  const validation = validate(trainerSchema, req.body);
  if (!validation.success) {
    return res.status(422).render('trainers/form', {
      pageTitle: 'Edit Trainer',
      activeNav: 'trainers',
      mode: 'edit',
      trainer: { ...existing, ...req.body, id },
      errors: validation.errors
    });
  }

  const data = validation.data;
  if (getTrainerByEmail(data.email, id)) {
    return res.status(422).render('trainers/form', {
      pageTitle: 'Edit Trainer',
      activeNav: 'trainers',
      mode: 'edit',
      trainer: { ...existing, ...data, id },
      errors: { email: 'Another trainer already uses this email address.' }
    });
  }

  try {
    run(
      `UPDATE trainers SET
         full_name = :full_name,
         contact_number = :contact_number,
         email = :email,
         address = :address,
         notes = :notes,
         updated_at = datetime('now')
       WHERE id = :id`,
      {
        id,
        full_name: data.full_name,
        contact_number: data.contact_number,
        email: data.email,
        address: data.address || '',
        notes: data.notes || ''
      }
    );
    setFlash(req, 'success', 'Trainer information updated successfully.');
    return res.redirect(`/trainers/${id}`);
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) {
      return res.status(422).render('trainers/form', {
        pageTitle: 'Edit Trainer',
        activeNav: 'trainers',
        mode: 'edit',
        trainer: { ...existing, ...data, id },
        errors: { email: 'Another trainer already uses this email address.' }
      });
    }
    return next(error);
  }
});

router.post('/:id/delete', (req, res) => {
  const id = parseId(req.params.id);
  const trainer = id ? getTrainer(id) : null;
  if (!trainer) return res.status(404).render('errors/404', { pageTitle: 'Trainer not found', currentPath: req.path });

  const files = all('SELECT file_name FROM certificates WHERE trainer_id = :id AND file_name IS NOT NULL', { id });
  run('DELETE FROM trainers WHERE id = :id', { id });
  for (const file of files) removeUploadedFile(file.file_name);

  setFlash(req, 'success', `Trainer ${trainer.full_name} and ${trainer.certificate_count} certificate record(s) were deleted.`);
  res.redirect('/trainers');
});

module.exports = router;
