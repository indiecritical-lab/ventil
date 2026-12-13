import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const config = [
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      // Reading browser storage or the clock after mount sets state in an effect on purpose:
      // doing it during render would break hydration.
      "react-hooks/set-state-in-effect": "off",
      // Switching company, deleting one and signing out reload the whole page on purpose, so no
      // client state of the previous company survives.
      "@next/next/no-location-assign-relative-destination": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", "data/**", "coverage/**"] },
];

export default config;
