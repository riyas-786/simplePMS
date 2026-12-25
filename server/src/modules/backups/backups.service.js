const { pool } = require('../../db');
const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const core = require('./backup-core');

let busy = false; // two backups at once would only slow each other down

const dirs = () => ({ backupDir: env.backupDir, uploadDir: env.uploadDir });

exports.list = async () => ({ data: core.listBackups(env.backupDir), folder: env.backupDir, keepAutomatic: env.backupKeep });

exports.create = async ({ kind = 'manual' } = {}) => {
  if (busy) throw new ApiError(409, 'A backup is already running. Try again in a moment.');
  busy = true;
  try {
    const made = await core.createBackup({ db: pool, ...dirs(), kind });
    if (kind === 'auto') core.pruneAutomatic(env.backupDir, env.backupKeep);
    return made;
  } finally {
    busy = false;
  }
};

exports.checkName = (name) => {
  if (!core.isValidName(name) || !core.listBackups(env.backupDir).some((b) => b.name === name)) {
    throw new ApiError(404, 'That backup was not found.');
  }
  return name;
};

exports.remove = async (name) => {
  exports.checkName(name);
  core.removeBackup(env.backupDir, name);
};

exports.folderFor = (name) => require('path').join(env.backupDir, exports.checkName(name));
