import { Router } from 'express';

const router = Router();

// GET /api/auth/me -> who the proxy says you are, and what you may do.
// The frontend calls this on load; it is the only way the UI learns the role.
router.get('/me', (req, res) => {
  res.json({ onyen: req.user.onyen, role: req.user.role });
});

export default router;
