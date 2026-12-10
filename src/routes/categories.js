'use strict';

const express = require('express');
const { get, run } = require('../db');
const { categorySchema, validate } = require('../lib/validation');
const { listCategories, getCategory } = require('../lib/queries');
const { setFlash } = require('../lib/flash');

const router = express.Router();

function parseId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function duplicateCheck(data, excludeId = null) {
  const errors = {};
  const nameTaken = get(
    `SELECT id FROM certificate_categories WHERE name = :name COLLATE NOCASE ${excludeId ? 'AND id <> :exclude_id' : ''}`,
    excludeId ? { name: data.name, exclude_id: excludeId } : { name: data.name }
  );
  if (nameTaken) errors.name = 'A category with this name already exists.';

  if (data.code) {
    const codeTaken = get(
      `SELECT id FROM certificate_categories WHERE code = :code COLLATE NOCASE ${excludeId ? 'AND id <> :exclude_id' : ''}`,
      excludeId ? { code: data.code, exclude_id: excludeId } : { code: data.code }
    );
    if (codeTaken) errors.code = 'This category code is already in use.';
  }
  return errors;
}

router.get('/', (req, res) => {
  res.render('categories/index', {
    pageTitle: 'Certificate Categories',
    activeNav: 'categories',
    categories: listCategories()
  });
});

router.get('/new', (req, res) => {
  res.render('categories/form', {
    pageTitle: 'Add Certificate Category',
    activeNav: 'categories',
    mode: 'create',
    category: { name: '', code: '', description: '', validity_months: 36, validity_unit: 'months' },
    errors: {}
  });
});

router.post('/', (req, res) => {
  const validation = validate(categorySchema, req.body);
  if (!validation.success) {
    return res.status(422).render('categories/form', {
      pageTitle: 'Add Certificate Category',
      activeNav: 'categories',
      mode: 'create',
      category: { ...req.body },
      errors: validation.errors
    });
  }

  const data = validation.data;
  const duplicates = duplicateCheck(data);
  if (Object.keys(duplicates).length) {
    return res.status(422).render('categories/form', {
      pageTitle: 'Add Certificate Category',
      activeNav: 'categories',
      mode: 'create',
      category: { ...data },
      errors: duplicates
    });
  }

  run(
    `INSERT INTO certificate_categories (name, code, description, validity_months, validity_unit)
     VALUES (:name, :code, :description, :validity_months, :validity_unit)`,
    {
      name: data.name,
      code: data.code ? data.code.toUpperCase() : null,
      description: data.description || '',
      validity_months: data.validity_months,
      validity_unit: data.validity_unit
    }
  );

  setFlash(req, 'success', `Certificate category "${data.name}" created.`);
  res.redirect('/categories');
});

// Quick-create endpoint for the "Add new" button on the certificate form.
router.post('/quick', (req, res) => {
  const validation = validate(categorySchema, req.body);
  if (!validation.success) {
    return res.status(422).json({ ok: false, errors: validation.errors });
  }

  const data = validation.data;
  const duplicates = duplicateCheck(data);
  if (Object.keys(duplicates).length) {
    return res.status(422).json({ ok: false, errors: duplicates });
  }

  const result = run(
    `INSERT INTO certificate_categories (name, code, description, validity_months, validity_unit)
     VALUES (:name, :code, :description, :validity_months, :validity_unit)`,
    {
      name: data.name,
      code: data.code ? data.code.toUpperCase() : null,
      description: data.description || '',
      validity_months: data.validity_months,
      validity_unit: data.validity_unit
    }
  );

  res.status(201).json({
    ok: true,
    category: {
      id: Number(result.lastInsertRowid),
      name: data.name,
      code: data.code ? data.code.toUpperCase() : '',
      validity_months: data.validity_months,
      validity_unit: data.validity_unit
    }
  });
});

router.get('/:id/edit', (req, res) => {
  const id = parseId(req.params.id);
  const category = id ? getCategory(id) : null;
  if (!category) return res.status(404).render('errors/404', { pageTitle: 'Category not found', currentPath: req.path });

  res.render('categories/form', {
    pageTitle: 'Edit Certificate Category',
    activeNav: 'categories',
    mode: 'edit',
    category,
    errors: {}
  });
});

router.post('/:id', (req, res) => {
  const id = parseId(req.params.id);
  const existing = id ? getCategory(id) : null;
  if (!existing) return res.status(404).render('errors/404', { pageTitle: 'Category not found', currentPath: req.path });

  const validation = validate(categorySchema, req.body);
  if (!validation.success) {
    return res.status(422).render('categories/form', {
      pageTitle: 'Edit Certificate Category',
      activeNav: 'categories',
      mode: 'edit',
      category: { ...existing, ...req.body, id },
      errors: validation.errors
    });
  }

  const data = validation.data;
  const duplicates = duplicateCheck(data, id);
  if (Object.keys(duplicates).length) {
    return res.status(422).render('categories/form', {
      pageTitle: 'Edit Certificate Category',
      activeNav: 'categories',
      mode: 'edit',
      category: { ...existing, ...data, id },
      errors: duplicates
    });
  }

  run(
    `UPDATE certificate_categories SET
       name = :name,
       code = :code,
       description = :description,
       validity_months = :validity_months,
       validity_unit = :validity_unit,
       updated_at = datetime('now')
     WHERE id = :id`,
    {
      id,
      name: data.name,
      code: data.code ? data.code.toUpperCase() : null,
      description: data.description || '',
      validity_months: data.validity_months,
      validity_unit: data.validity_unit
    }
  );

  setFlash(req, 'success', 'Certificate category updated.');
  res.redirect('/categories');
});

router.post('/:id/delete', (req, res) => {
  const id = parseId(req.params.id);
  const category = id ? getCategory(id) : null;
  if (!category) return res.status(404).render('errors/404', { pageTitle: 'Category not found', currentPath: req.path });

  const usage = get('SELECT COUNT(*) AS total FROM certificates WHERE category_id = :id', { id }).total;
  if (usage > 0) {
    setFlash(req, 'warning', `"${category.name}" cannot be deleted because ${usage} certificate(s) use it. Reassign those certificates first.`);
    return res.redirect('/categories');
  }

  run('DELETE FROM certificate_categories WHERE id = :id', { id });
  setFlash(req, 'success', `Certificate category "${category.name}" deleted.`);
  res.redirect('/categories');
});

module.exports = router;
