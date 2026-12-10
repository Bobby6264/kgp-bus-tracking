import { Router } from 'express';
import { cancelTrip, uncancelTrip, getCancelledTrips } from '../../controllers/user/trip.controller.js';
import { checkRole } from '../../middleware/auth.middleware.js';
import { userApiAuth } from '../../middleware/userAuth.middleware.js';

const router = Router();

router.use(userApiAuth);

router.post('/cancel', checkRole(['driver', 'admin']), cancelTrip);
router.post('/uncancel', checkRole(['driver', 'admin']), uncancelTrip);
router.get('/cancelled', getCancelledTrips);

export default router;
