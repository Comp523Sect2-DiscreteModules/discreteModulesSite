import { requireRole } from './roles.js';

// Admins and super admins pass; students get a 403.
export const requireAdmin = requireRole('admin');
