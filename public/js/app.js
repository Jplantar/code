/* ============================================================
   TVET Certification Monitoring — progressive UI behaviour
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Mobile sidebar ---------- */
  function openSidebar() {
    document.body.classList.add('sidebar-open');
  }
  function closeSidebar() {
    document.body.classList.remove('sidebar-open');
  }

  document.querySelectorAll('[data-sidebar-toggle]').forEach(function (button) {
    button.addEventListener('click', function () {
      document.body.classList.toggle('sidebar-open');
    });
  });
  document.querySelectorAll('[data-sidebar-close]').forEach(function (element) {
    element.addEventListener('click', closeSidebar);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeSidebar();
  });

  /* ---------- Confirmation for destructive actions ---------- */
  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      var message = form.getAttribute('data-confirm') || 'Are you sure you want to continue?';
      if (!window.confirm(message)) {
        event.preventDefault();
      }
    });
  });

  /* ---------- Auto-submit selects ---------- */
  document.querySelectorAll('[data-auto-submit]').forEach(function (select) {
    select.addEventListener('change', function () {
      var form = select.closest('form');
      if (form) form.submit();
    });
  });

  /* ---------- Password visibility ---------- */
  document.querySelectorAll('[data-toggle-password]').forEach(function (button) {
    button.addEventListener('click', function () {
      var target = document.getElementById(button.getAttribute('data-toggle-password'));
      if (!target) return;
      var isPassword = target.getAttribute('type') === 'password';
      target.setAttribute('type', isPassword ? 'text' : 'password');
      var icon = button.querySelector('i');
      if (icon) {
        icon.className = isPassword ? 'bi bi-eye-slash' : 'bi bi-eye';
      }
      button.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
    });
  });

  /* ---------- Print report ---------- */
  document.querySelectorAll('[data-action="print"]').forEach(function (button) {
    button.addEventListener('click', function () {
      window.print();
    });
  });

  /* ---------- Custom file input display ---------- */
  document.querySelectorAll('[data-file-input]').forEach(function (input) {
    input.addEventListener('change', function () {
      var label = document.querySelector('[data-file-name]');
      if (!label) return;
      if (input.files && input.files.length) {
        label.textContent = input.files[0].name;
      } else {
        label.textContent = label.getAttribute('data-default') || 'Choose a certificate file';
      }
    });
  });

  /* ---------- Certificate form: validity + live status preview ---------- */
  var issueInput = document.getElementById('issue_date');
  var expiryInput = document.getElementById('expiration_date');
  var categorySelect = document.getElementById('category_id');
  var preview = document.getElementById('status-preview');

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function toISO(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function addMonths(date, months) {
    var copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var day = copy.getDate();
    copy.setDate(1);
    copy.setMonth(copy.getMonth() + months);
    var lastDay = new Date(copy.getFullYear(), copy.getMonth() + 1, 0).getDate();
    copy.setDate(Math.min(day, lastDay));
    return copy;
  }

  function addDays(date, days) {
    var copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + days);
    return copy;
  }

  function addValidity(date, value, unit) {
    return unit === 'days' ? addDays(date, value) : addMonths(date, value);
  }

  function readValidity(option) {
    if (!option) return { value: 0, unit: 'months' };
    return {
      value: parseInt(option.getAttribute('data-validity-value') || '0', 10),
      unit: option.getAttribute('data-validity-unit') || 'months'
    };
  }

  function computeStatus(expiration, now) {
    if (!expiration) return null;
    var expires = new Date(expiration + 'T00:00:00');
    if (isNaN(expires.getTime())) return null;
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (expires < today) return 'expired';
    var windowEnd = addMonths(today, 3);
    if (expires <= windowEnd) return 'expiring';
    return 'active';
  }

  function updatePreview() {
    if (!preview || !expiryInput) return;
    var value = expiryInput.value;
    var status = computeStatus(value, new Date());
    preview.classList.remove('preview-active', 'preview-expiring', 'preview-expired');

    if (!status) {
      preview.innerHTML = '<i class="bi bi-circle"></i> Status appears automatically';
      return;
    }

    var labels = {
      active: '<i class="bi bi-patch-check-fill"></i> Active',
      expiring: '<i class="bi bi-exclamation-triangle-fill"></i> Expiring Soon',
      expired: '<i class="bi bi-x-octagon-fill"></i> Expired'
    };
    preview.innerHTML = labels[status];
    preview.classList.add('preview-' + status);
  }

  var autoFilled = false;

  if (categorySelect && expiryInput) {
    categorySelect.addEventListener('change', function () {
      var validity = readValidity(categorySelect.options[categorySelect.selectedIndex]);
      if (!issueInput || !issueInput.value || !validity.value) return;
      if (expiryInput.value && !autoFilled) return;
      var issue = new Date(issueInput.value + 'T00:00:00');
      if (isNaN(issue.getTime())) return;
      expiryInput.value = toISO(addValidity(issue, validity.value, validity.unit));
      autoFilled = true;
      updatePreview();
    });
  }

  if (expiryInput) {
    expiryInput.addEventListener('input', function () {
      autoFilled = false;
      updatePreview();
    });
    updatePreview();
  }

  if (issueInput) {
    issueInput.addEventListener('change', function () {
      if (!autoFilled || !categorySelect) return;
      var validity = readValidity(categorySelect.options[categorySelect.selectedIndex]);
      if (!validity.value) return;
      var issue = new Date(issueInput.value + 'T00:00:00');
      if (isNaN(issue.getTime())) return;
      expiryInput.value = toISO(addValidity(issue, validity.value, validity.unit));
      updatePreview();
    });
  }

  /* ---------- Certificate form: quick-add category ---------- */
  var quickForm = document.getElementById('quick-category-form');
  if (quickForm && categorySelect) {
    var quickError = document.getElementById('quick-category-error');

    function showQuickError(message) {
      if (!quickError) return;
      quickError.textContent = message;
      quickError.hidden = !message;
    }

    quickForm.addEventListener('submit', function (event) {
      event.preventDefault();
      showQuickError('');
      var submitButton = quickForm.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;

      var payload = new URLSearchParams(new FormData(quickForm));

      fetch(quickForm.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: payload
      }).then(function (response) {
        return response.json().then(function (data) {
          return { status: response.status, data: data };
        });
      }).then(function (result) {
        var data = result.data || {};
        if (result.status !== 201 || !data.ok) {
          var errors = data.errors || {};
          showQuickError(errors.name || errors.code || errors.validity_months || data.message || 'Could not add the category. Please try again.');
          return;
        }

        var category = data.category;
        var option = document.createElement('option');
        option.value = category.id;
        option.textContent = category.name + (category.code ? ' (' + category.code + ')' : '');
        option.setAttribute('data-validity-value', category.validity_months);
        option.setAttribute('data-validity-unit', category.validity_unit);
        categorySelect.appendChild(option);
        categorySelect.value = String(category.id);
        categorySelect.dispatchEvent(new Event('change'));

        quickForm.reset();
        var modal = window.bootstrap && window.bootstrap.Modal.getInstance(document.getElementById('category-modal'));
        if (modal) modal.hide();
      }).catch(function () {
        showQuickError('Network error. Please try again.');
      }).finally(function () {
        if (submitButton) submitButton.disabled = false;
      });
    });

    var categoryModal = document.getElementById('category-modal');
    if (categoryModal) {
      categoryModal.addEventListener('shown.bs.modal', function () {
        var nameInput = document.getElementById('quick_category_name');
        if (nameInput) nameInput.focus();
      });
      categoryModal.addEventListener('hidden.bs.modal', function () {
        quickForm.reset();
        showQuickError('');
      });
    }
  }

  /* ---------- Bootstrap tooltips ---------- */
  if (window.bootstrap && window.bootstrap.Tooltip) {
    document.querySelectorAll('[data-bs-toggle="tooltip"]').forEach(function (element) {
      new window.bootstrap.Tooltip(element);
    });
  }

  /* ---------- Auto-dismiss flash messages ---------- */
  document.querySelectorAll('[data-auto-dismiss]').forEach(function (alert) {
    window.setTimeout(function () {
      alert.classList.remove('show');
      window.setTimeout(function () { alert.remove(); }, 200);
    }, 6500);
  });
})();
