'use strict';

const { z } = require('zod');

const trimmed = (max, label) => z.string().trim().max(max, `${label} must be at most ${max} characters.`);
const requiredText = (min, max, label) =>
  z.string().trim().min(min, `${label} is required.`).max(max, `${label} must be at most ${max} characters.`);

const emailField = z.string().trim().toLowerCase().email('Enter a valid email address.');

const dateField = (label) =>
  z.string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a valid date.`)
    .refine((value) => {
      const [year, month, day] = value.split('-').map(Number);
      if (year < 1900 || year > 2200) return false;
      const date = new Date(Date.UTC(year, month - 1, day));
      return date.getUTCFullYear() === year
        && date.getUTCMonth() === month - 1
        && date.getUTCDate() === day;
    }, `${label} must be a real calendar date.`);

const phoneField = z.string()
  .trim()
  .min(7, 'Contact number is required.')
  .max(30, 'Contact number is too long.')
  .regex(/^[0-9+()\-.\s]+$/, 'Contact number contains invalid characters.');

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or username.').max(150),
  password: z.string().min(1, 'Enter your password.').max(200)
});

const trainerSchema = z.object({
  full_name: requiredText(2, 120, 'Full name'),
  contact_number: phoneField,
  email: emailField,
  address: trimmed(300, 'Address').optional().default(''),
  notes: trimmed(1000, 'Notes').optional().default('')
});

const categorySchema = z.object({
  name: requiredText(2, 100, 'Category name'),
  code: z.string().trim().max(20, 'Code must be at most 20 characters.').optional().default(''),
  description: trimmed(500, 'Description').optional().default(''),
  validity_months: z.coerce.number().int().min(1, 'Validity must be at least 1.').max(120, 'Validity cannot exceed 120.'),
  validity_unit: z.enum(['months', 'days']).default('months')
});

const certificateSchema = z.object({
  trainer_id: z.coerce.number().int().positive('Select a trainer.'),
  category_id: z.coerce.number().int().positive('Select a certificate category.'),
  certificate_number: requiredText(2, 100, 'Certificate number'),
  issue_date: dateField('Issue date'),
  expiration_date: dateField('Expiration date'),
  notes: trimmed(1000, 'Notes').optional().default('')
});

const settingsSchema = z.object({
  full_name: requiredText(2, 120, 'Full name'),
  email: emailField,
  username: requiredText(3, 50, 'Username').regex(/^[a-zA-Z0-9._-]+$/, 'Username may only contain letters, numbers, dots, underscores and hyphens.'),
  org_name: requiredText(2, 150, 'Organisation name'),
  notification_email: z.union([z.literal(''), emailField]),
  notifications_enabled: z.enum(['0', '1']).default('1')
});

const passwordSchema = z.object({
  current_password: z.string().min(1, 'Enter your current password.'),
  new_password: z.string().min(10, 'New password must be at least 10 characters.').max(200),
  confirm_password: z.string().min(1, 'Confirm your new password.')
}).refine((data) => data.new_password === data.confirm_password, {
  message: 'New passwords do not match.',
  path: ['confirm_password']
});

const testEmailSchema = z.object({
  recipient: emailField
});

const smtpSchema = z.object({
  smtp_host: requiredText(1, 200, 'SMTP host'),
  smtp_port: z.coerce.number().int().min(1, 'Port must be between 1 and 65535.').max(65535, 'Port must be between 1 and 65535.'),
  smtp_secure: z.enum(['0', '1']).default('1'),
  smtp_user: emailField,
  smtp_from_name: requiredText(2, 100, 'Sender display name'),
  smtp_password: z.string().max(200).optional().default('')
});

/** Convert a ZodError into a { field: message } map (first error per field). */
function fieldErrors(error) {
  const errors = {};
  for (const issue of error.issues || []) {
    const key = issue.path && issue.path.length ? String(issue.path[0]) : 'form';
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

/**
 * Validate data against a Zod schema.
 * @returns {{ success: boolean, data?: any, errors: Record<string,string> }}
 */
function validate(schema, data) {
  const result = schema.safeParse(data);
  if (result.success) return { success: true, data: result.data, errors: {} };
  return { success: false, data: null, errors: fieldErrors(result.error) };
}

module.exports = {
  loginSchema,
  trainerSchema,
  categorySchema,
  certificateSchema,
  settingsSchema,
  passwordSchema,
  testEmailSchema,
  smtpSchema,
  validate,
  fieldErrors
};
