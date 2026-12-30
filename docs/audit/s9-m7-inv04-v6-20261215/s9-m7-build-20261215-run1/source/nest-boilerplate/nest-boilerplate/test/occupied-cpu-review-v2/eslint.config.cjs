const path = require("path");
module.exports = [
  ...require("../../eslint.config.js"),
  {
    files: ["src/**/*.ts", "test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: "test/occupied-cpu-review-v2/tsconfig.json",
        tsconfigRootDir: path.resolve(__dirname, "../.."),
      },
    },
  },
];
