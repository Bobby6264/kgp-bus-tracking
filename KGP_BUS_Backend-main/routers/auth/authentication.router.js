import { Router } from "express";
import {
  loginUser,
  logoutUser,
  registerUser,
  authenticateUser
} from "../../controllers/auth/authentication.controller.js";

import { checkForUserAuthentication } from "../../middleware/auth.middleware.js";

const router = Router();
router.route("/signup").post(registerUser);
router.route("/login").post(loginUser);
router.route("/authenticate").get(checkForUserAuthentication, authenticateUser);
router.route("/logout").post(checkForUserAuthentication, logoutUser);

export default router;
