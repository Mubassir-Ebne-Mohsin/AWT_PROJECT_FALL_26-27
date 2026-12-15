"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEMO_ACCOUNTS = void 0;
exports.seedDemoAccounts = seedDemoAccounts;
const argon2 = __importStar(require("argon2"));
const node_crypto_1 = require("node:crypto");
const account_role_enum_1 = require("../../common/enums/account-role.enum");
const role_enum_1 = require("../../common/enums/role.enum");
const user_entity_1 = require("../users/entities/user.entity");
const account_roles_service_1 = require("./account-roles.service");
exports.DEMO_ACCOUNTS = [
    { email: "demo-user@example.test", displayName: "Demo User", roles: [] },
    { email: "demo-instructor@example.test", displayName: "Demo Instructor", roles: [account_role_enum_1.AccountRole.INSTRUCTOR] },
    { email: "demo-reviewer@example.test", displayName: "Demo Reviewer", roles: [account_role_enum_1.AccountRole.REVIEWER] },
    { email: "demo-support@example.test", displayName: "Demo Support", roles: [account_role_enum_1.AccountRole.SUPPORT] },
    { email: "demo-admin@example.test", displayName: "Demo Admin", roles: [account_role_enum_1.AccountRole.ADMIN] },
];
async function seedDemoAccounts(db, options) {
    if (options.production)
        throw new Error("Demo accounts are never created in production");
    const roles = new account_roles_service_1.AccountRolesService(db);
    const users = db.getRepository(user_entity_1.User);
    const created = [];
    for (const account of exports.DEMO_ACCOUNTS) {
        let user = await users.findOneBy({ email: account.email });
        let password = null;
        if (!user) {
            password = (0, node_crypto_1.randomBytes)(15).toString("base64url");
            user = await users.save(users.create({ email: account.email, displayName: account.displayName, passwordHash: await argon2.hash(password), role: role_enum_1.Role.USER }));
        }
        for (const role of account.roles)
            await roles.grant(account_roles_service_1.OPERATOR, user.id, { role });
        created.push({ email: account.email, password, roles: await roles.rolesOf(user.id) });
    }
    return created;
}
