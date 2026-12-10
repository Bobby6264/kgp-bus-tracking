import { Router } from "express";
import {
    driverpage,
    userpage,
    adminpage
} from "../../controllers/auth/redirect.controller.js";

import { checkForUserAuthentication, checkRole } from "../../middleware/auth.middleware.js";

const router = Router();
router.use('/logged_in', checkForUserAuthentication);
router.param('user_id', (req, res, next, userId) => {
  if (String(req.userData.userId || req.userData.id) !== userId) {
    return res.status(403).json({ error: 'Access denied' });
  }
  next();
});
router.route("/logged_in/:user_id/driver").get(checkRole('driver'), driverpage);
router.route("/logged_in/:user_id/users").get(userpage);
router.route("/logged_in/:user_id/admin").get(checkRole('admin'), adminpage);

export default router;