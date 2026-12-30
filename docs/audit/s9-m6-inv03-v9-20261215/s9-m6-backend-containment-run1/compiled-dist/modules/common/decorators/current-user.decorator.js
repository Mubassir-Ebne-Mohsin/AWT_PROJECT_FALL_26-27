"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OptionalCurrentUser = exports.CurrentUser = void 0;
const common_1 = require("@nestjs/common");
const auth_helper_1 = require("../helpers/auth.helper");
const errors_1 = require("../errors");
exports.CurrentUser = (0, common_1.createParamDecorator)((_data, context) => {
    const user = (0, auth_helper_1.getCurrentUser)(context.switchToHttp().getRequest());
    if (!user)
        throw new errors_1.AppException("UNAUTHENTICATED", "You are not signed in");
    return user;
});
exports.OptionalCurrentUser = (0, common_1.createParamDecorator)((_data, context) => (0, auth_helper_1.getCurrentUser)(context.switchToHttp().getRequest()));
