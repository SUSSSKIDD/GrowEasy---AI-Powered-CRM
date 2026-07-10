import { Router } from "express";
import { getPresignedUrl } from "../controllers/upload.controller";

const router = Router();

router.post("/", getPresignedUrl);

export default router;
