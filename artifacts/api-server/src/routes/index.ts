import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import telegramRouter from "./telegram.js";
import razorpayRouter from "./razorpay.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(telegramRouter);
router.use(razorpayRouter);

export default router;
