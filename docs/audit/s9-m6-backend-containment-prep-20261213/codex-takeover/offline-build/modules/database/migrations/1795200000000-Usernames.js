"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Usernames1795200000000 = void 0;
class Usernames1795200000000 {
    name = "Usernames1795200000000";
    async up(query) {
        await query.query("ALTER TABLE users ADD COLUMN username varchar(30)");
        await query.query("ALTER TABLE users ADD CONSTRAINT ck_users_username CHECK (username ~ '^[a-z0-9_]{3,30}$')");
        await query.query("ALTER TABLE users ADD CONSTRAINT uq_users_username UNIQUE (username)");
    }
    async down(query) {
        await query.query("ALTER TABLE users DROP COLUMN username");
    }
}
exports.Usernames1795200000000 = Usernames1795200000000;
