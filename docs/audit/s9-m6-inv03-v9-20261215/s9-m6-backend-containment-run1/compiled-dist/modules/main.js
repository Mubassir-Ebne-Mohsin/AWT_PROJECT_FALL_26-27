"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const app_module_1 = require("./app.module");
const app_setup_1 = require("./app.setup");
const config_1 = require("./config");
const hosting_config_1 = require("./config/hosting.config");
const typeorm_1 = require("typeorm");
async function bootstrap() {
    (0, hosting_config_1.assertHostedConfiguration)(config_1.appConfig.env);
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    (0, app_setup_1.configureApp)(app);
    const swagger = (0, app_setup_1.setupSwagger)(app);
    if (config_1.appConfig.env.HOSTED_MODE && await app.get(typeorm_1.DataSource).showMigrations()) {
        await app.close();
        throw new Error("Pending migrations: run the dedicated migration job before starting the API");
    }
    const { PORT } = config_1.appConfig.env;
    await app.listen(PORT);
    new common_1.Logger("Bootstrap").log(`StressForge API listening on port ${PORT}/v1${swagger ? " (docs: /docs)" : " (public docs disabled)"}`);
}
bootstrap();
