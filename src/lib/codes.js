'use strict';

const { get } = require('../db');

/** Generate a sequential, human-readable trainer ID such as TRN-2026-0007. */
function nextTrainerCode() {
  const year = new Date().getFullYear();
  const prefix = `TRN-${year}-`;
  const last = get(
    `SELECT trainer_code FROM trainers
     WHERE trainer_code LIKE :prefix
     ORDER BY trainer_code DESC LIMIT 1`,
    { prefix: `${prefix}%` }
  );

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(String(last.trainer_code).split('-').pop(), 10);
    if (Number.isInteger(parsed)) sequence = parsed + 1;
  }

  let code = `${prefix}${String(sequence).padStart(4, '0')}`;
  while (get('SELECT id FROM trainers WHERE trainer_code = :code', { code })) {
    sequence += 1;
    code = `${prefix}${String(sequence).padStart(4, '0')}`;
  }
  return code;
}

module.exports = { nextTrainerCode };
