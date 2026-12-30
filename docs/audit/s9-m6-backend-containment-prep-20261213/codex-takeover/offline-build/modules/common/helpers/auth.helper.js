"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCurrentUser = void 0;
const getCurrentUser = (req) => req.user?.id ? req.user : null;
exports.getCurrentUser = getCurrentUser;
