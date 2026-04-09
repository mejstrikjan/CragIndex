const ENTITY_NAMES = [
  'areas',
  'crags',
  'sectors',
  'routes',
  'ascents',
  'sessions',
  'user_profile',
];

const DEFAULT_USER_ID = 'local-user';
const DEFAULT_HOST =
  process.env.SYNC_SERVER_HOST ||
  (process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT_ID ? '::' : '0.0.0.0');
const DEFAULT_PORT = Number(process.env.PORT || process.env.SYNC_SERVER_PORT || 4000);

module.exports = {
  DEFAULT_HOST,
  DEFAULT_PORT,
  DEFAULT_USER_ID,
  ENTITY_NAMES,
};
