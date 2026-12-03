'use strict';
const { ApiError } = require('./errors');

const ROLE_ADMIN = 'Administrator';
const ROLE_CATALOGUE = 'Catalogue Manager';
const ROLE_ENQUIRY = 'Enquiry Manager';
const ROLE_CONTENT = 'Content Manager';
const ALL_ROLES = [ROLE_ADMIN, ROLE_CATALOGUE, ROLE_ENQUIRY, ROLE_CONTENT];
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Effective staff role names. Superusers implicitly hold every role. */
async function staffRoles(user) {
  if (!user) return new Set();
  if (user.is_superuser) return new Set(ALL_ROLES);
  return new Set((user.roles || []).filter((r) => ALL_ROLES.includes(r)));
}

const isStaff = (user) => Boolean(user && user.is_staff);

/** Public reads allowed; writes require staff + one of `roles`. */
const hasStaffRole = (roles, { publicReads = true } = {}) => async (req) => {
  if (publicReads && SAFE_METHODS.has(req.method)) return true;
  const { user } = req;
  if (!isStaff(user)) return false;
  if (user.is_superuser) return true;
  const have = await staffRoles(user);
  return roles.some((r) => have.has(r));
};

const canManageCatalogue = hasStaffRole([ROLE_CATALOGUE]);
const canManageContent = hasStaffRole([ROLE_CONTENT]);
const canManageEnquiries = hasStaffRole([ROLE_ENQUIRY], { publicReads: false });
const canUploadImages = hasStaffRole([ROLE_CATALOGUE, ROLE_CONTENT]);
const isAdminUser = async (req) => isStaff(req.user);
const allowAny = async () => true;

/** Express middleware from a permission function. 401 when anonymous, 403 when authenticated. */
function requirePermission(check) {
  return async (req, res, next) => {
    if (await check(req)) return next();
    if (!req.user) {
      throw new ApiError(401, 'Authentication credentials were not provided.', { 'WWW-Authenticate': 'Bearer realm="api"' });
    }
    throw new ApiError(403, 'You do not have permission to perform this action.');
  };
}

module.exports = {
  ROLE_ADMIN, ROLE_CATALOGUE, ROLE_ENQUIRY, ROLE_CONTENT, ALL_ROLES,
  staffRoles, requirePermission,
  canManageCatalogue, canManageContent, canManageEnquiries, canUploadImages, isAdminUser, allowAny,
};
