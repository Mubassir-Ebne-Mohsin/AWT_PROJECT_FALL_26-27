jest.mock('dotenv', () => ({ config: () => ({ parsed: {} }) }));
require('./setup-env.ts');
