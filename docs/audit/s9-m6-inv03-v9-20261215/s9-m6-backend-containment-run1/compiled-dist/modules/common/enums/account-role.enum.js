"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasPermission = exports.PERMISSIONS = exports.Permission = exports.GRANTABLE_ROLES = exports.ACCOUNT_ROLE_ORDER = exports.AccountRole = void 0;
var AccountRole;
(function (AccountRole) {
    AccountRole["USER"] = "user";
    AccountRole["INSTRUCTOR"] = "instructor";
    AccountRole["REVIEWER"] = "reviewer";
    AccountRole["SUPPORT"] = "support";
    AccountRole["ADMIN"] = "admin";
})(AccountRole || (exports.AccountRole = AccountRole = {}));
exports.ACCOUNT_ROLE_ORDER = [AccountRole.USER, AccountRole.INSTRUCTOR, AccountRole.REVIEWER, AccountRole.SUPPORT, AccountRole.ADMIN];
exports.GRANTABLE_ROLES = [AccountRole.INSTRUCTOR, AccountRole.REVIEWER, AccountRole.SUPPORT, AccountRole.ADMIN];
var Permission;
(function (Permission) {
    Permission["ADMIN_USERS_READ"] = "admin.users.read";
    Permission["ADMIN_ROLES_GRANT"] = "admin.roles.grant";
    Permission["ADMIN_AUDIT_READ"] = "admin.audit.read";
    Permission["ADMIN_USERS_SUSPEND"] = "admin.users.suspend";
    Permission["ADMIN_METRICS_READ"] = "admin.metrics.read";
    Permission["REVIEW_READ"] = "review.read";
    Permission["CHALLENGE_MANAGE"] = "challenge.manage";
    Permission["SUPPORT_INBOX_READ"] = "support.inbox.read";
    Permission["SUPPORT_INBOX_REPLY"] = "support.inbox.reply";
})(Permission || (exports.Permission = Permission = {}));
exports.PERMISSIONS = {
    [AccountRole.USER]: [],
    [AccountRole.INSTRUCTOR]: [Permission.CHALLENGE_MANAGE],
    [AccountRole.REVIEWER]: [Permission.REVIEW_READ],
    [AccountRole.SUPPORT]: [Permission.SUPPORT_INBOX_READ, Permission.SUPPORT_INBOX_REPLY],
    [AccountRole.ADMIN]: [Permission.ADMIN_USERS_READ, Permission.ADMIN_ROLES_GRANT, Permission.ADMIN_AUDIT_READ, Permission.ADMIN_USERS_SUSPEND, Permission.ADMIN_METRICS_READ],
};
const hasPermission = (roles, permission) => roles.some((role) => exports.PERMISSIONS[role]?.includes(permission) ?? false);
exports.hasPermission = hasPermission;
