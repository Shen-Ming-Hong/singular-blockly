//@ts-check

'use strict';

const path = require('path');
const webpack = require('webpack');
const CopyPlugin = require('copy-webpack-plugin');

//@ts-check
/** @typedef {import('webpack').Configuration} WebpackConfig **/

/** @type WebpackConfig */
const extensionConfig = {
	target: 'node', // VS Code extensions run in a Node.js-context 📖 -> https://webpack.js.org/configuration/node/
	mode: 'none', // this leaves the source code as close as possible to the original (when packaging we set this to 'production')

	entry: './src/extension.ts', // the entry point of this extension, 📖 -> https://webpack.js.org/configuration/entry-context/
	output: {
		// the bundle is stored in the 'dist' folder (check package.json), 📖 -> https://webpack.js.org/configuration/output/
		path: path.resolve(__dirname, 'dist'),
		filename: 'extension.js',
		libraryTarget: 'commonjs2',
		clean: true,
	},
	externals: {
		vscode: 'commonjs vscode', // the vscode-module is created on-the-fly and must be excluded. Add other modules that cannot be webpack'ed, 📖 -> https://webpack.js.org/configuration/externals/
		// modules added here also need to be included by VSIX packaging rules
		'node-ssh': 'commonjs node-ssh', // SSH/SCP for TXT Controller support
	},
	resolve: {
		// support reading TypeScript and JavaScript files, 📖 -> https://github.com/TypeStrong/ts-loader
		extensions: ['.ts', '.js'],
	},
	module: {
		rules: [
			{
				test: /\.ts$/,
				exclude: /node_modules/,
				use: [
					{
						loader: 'ts-loader',
					},
				],
			},
		],
	},
	plugins: [
		// @vscode/proxy-agent conditionally imports this Windows-only native addon.
		// The managed fetch adapter disables that optional branch so one VSIX can be
		// built on any supported OS without embedding a platform-specific binary.
		new webpack.IgnorePlugin({ resourceRegExp: /^@vscode\/windows-ca-certs$/ }),
		new CopyPlugin({
			patterns: [
				{ from: 'resources/project-skills/singular-blockly', to: 'project-skills/singular-blockly' },
				{ from: 'resources/managed-runtime', to: 'managed-runtime' },
				{ from: 'resources/esp32-ota', to: 'esp32-ota' },
			],
		}),
	],
	devtool: 'nosources-source-map',
	infrastructureLogging: {
		level: 'log', // enables logging required for problem matchers
	},
};

module.exports = extensionConfig;
