import { Router } from "express";
import {
  loginUser,
  logoutUser,
  registerUser,
  authenticateUser
} from "../../controllers/auth/authentication.controller.js";

import { checkForUserAuthentication } from "../../middleware/auth.middleware.js";

import { privateAccess } from "../../config/access.js";

const router = Router();
router.route("/signup").post((req, res, next) => {
  if (privateAccess) return res.status(403).json({ message: "This demo is invite-only." });
  return registerUser(req, res, next);
});
router.route("/login").post(loginUser);
router.route("/authenticate").get(checkForUserAuthentication, authenticateUser);
router.route("/logout").post(checkForUserAuthentication, logoutUser);

export default router;
