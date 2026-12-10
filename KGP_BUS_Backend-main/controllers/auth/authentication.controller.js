import { pool } from "../../config/db.js";
import { ApiError } from "../../utilities/ApiError.js";
import { asyncHandler } from "../../utilities/asyncHandler.js";
import { logger } from "../../utilities/logger.js";
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { isAllowedAccount } from "../../config/access.js";

// Register a new user
export const registerUser = asyncHandler(async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || username.trim() === "") throw new ApiError(500, "Name is required");

  if (!email || email.trim() === "")
    throw new ApiError(501, "Email is required");

  if (!password || password.trim() === "")
    throw new ApiError(502, "Password is required");

  try {
    // Check if user already exists
    const userExists = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (userExists.rows.length > 0) {
      throw new ApiError(409, "Unable to create user, user already exists");
    }

    // Hash password and create user
    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await pool.query(
      'INSERT INTO users (username, email, password) VALUES ($1, $2, $3) RETURNING id',
      [username, email, hashedPassword]
    );

    logger.info("User registered successfully", { userId: result.rows[0].id });

    res.status(201).json({
      message: "user created",
      userId: result.rows[0].id
    });

  } catch (error) {
    logger.error("Error registering user", error);
    throw new ApiError(500, "Internal Server Error");
  }
});

// Login user
export const loginUser = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (typeof email !== "string" || email.trim() === "") {
    return res.status(400).json({ message: "Email is required" });
  }
  if (typeof password !== "string" || password.trim() === "") {
    return res.status(400).json({ message: "Password is required" });
  }

  if (!isAllowedAccount(email)) {
    return res.status(401).json({ message: "Invalid email or password" });
  }

  try {
    // Find user by email
    const result = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Compare password
    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Generate JWT token
    const token = jwt.sign(
      {
        email: user.email,
        userId: user.id,
        role: user.role
      },
      process.env.JWT_SECRET || process.env.JWT_KEY,
      { expiresIn: '2h' }
    );

    // Set cookie and return response
    res.cookie('jwtToken', token, {
      httpOnly: true,
      secure: true, // Ensure secure cookies
      sameSite: 'none',
      maxAge: 3600 * 1000 * 2
    });

    // Log success without sensitive details
    logger.info("User login successful", { userId: user.id, role: user.role });

    return res.status(200).json({
      message: 'Auth successful',
      token: token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    logger.error("Login error occurred", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

export const authenticateUser = asyncHandler(async (req, res) => {
  try {
    const userId = req.userData?.userId || req.userData?.id;
    if (!userId) {
      return res.status(401).json({ message: "Authentication Failed - Invalid session" });
    }

    const result = await pool.query(
      'SELECT id, username, email, role FROM users WHERE id = $1',
      [userId]
    );

    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    logger.info("User authenticated", { id: user.id, role: user.role });

    return res.status(200).json({ user });
  } catch (error) {
    logger.error("Authentication error", error);
    return res.status(500).json({ message: "Authentication Failed - Server error" });
  }
});


export const logoutUser = asyncHandler(async (req, res) => {
  try {
    const frontendURL = process.env.FRONTEND_URL_LOCAL;

    // Clear JWT cookie
    res.clearCookie('jwtToken', {
      httpOnly: true,
      secure: true, // Ensure secure cookies
      sameSite: 'none'
    });

    logger.info("User logged out");

    // Respond with success message
    res.status(200).json({
      success: true,
      message: 'Successfully logged out',
      redirectUrl: frontendURL
    });
  } catch (error) {
    logger.error("Logout error", error);
    res.status(500).json({
      success: false,
      message: 'Error during logout'
    });
  }
});