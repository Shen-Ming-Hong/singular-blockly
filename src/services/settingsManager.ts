/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { applyEdits, modify, parse, type FormattingOptions, type ParseError } from 'jsonc-parser';
import * as path from 'path';
import * as vscode from 'vscode';
import { FileService } from './fileService';
import { log } from './logging';
import { syncManagedSettings } from './platformioIni';
import { SupportedLanguageCode } from '../types/language';

export const VALID_LANGUAGES = [
	'auto',
	'en',
	'zh-hant',
	'ja',
	'ko',
	'es',
	'fr',
	'de',
	'it',
	'pt-br',
	'ru',
	'pl',
	'hu',
	'cs',
	'bg',
	'tr',
] as const;

type LanguagePreference = (typeof VALID_LANGUAGES)[number];

function isValidLanguage(language: string): language is LanguagePreference {
	return (VALID_LANGUAGES as readonly string[]).includes(language);
}

/**
 * 設定管理器類別
 * 負責處理專案和擴充功能的設定
 */
export class SettingsManager {
	private readonly VS_CODE_DIR = '.vscode';
	private readonly SETTINGS_FILE = 'settings.json';
	private fileService: FileService;

	// 自動備份設定鍵名
	private readonly AUTO_BACKUP_INTERVAL_KEY = 'singular-blockly.autoBackupInterval';
	private readonly DEFAULT_AUTO_BACKUP_INTERVAL = 30; // 預設 30 分鐘
	private readonly AUTO_BACKUP_ENABLED_KEY = 'singular-blockly.autoBackupEnabled';

	/**
	 * 偵測是否已安裝 PlatformIO provider 擴充功能（官方 platformio.platformio-ide
	 * 或相容分支 pioarduino.pioarduino-ide）。以欄位形式提供，方便測試覆寫。
	 */
	public platformIOProviderDetector: () => boolean = () =>
		vscode.extensions.getExtension('platformio.platformio-ide') !== undefined ||
		vscode.extensions.getExtension('pioarduino.pioarduino-ide') !== undefined;

	/**
	 * 建立設定管理器實例
	 * @param workspacePath 工作區路徑
	 * @param fileService 可選的檔案服務實例（主要用於測試）
	 */
	constructor(private workspacePath: string, fileService?: FileService) {
		this.fileService = fileService || new FileService(workspacePath);
	}

	/**
	 * 取得 VS Code 設定檔的路徑
	 */
	private get settingsPath(): string {
		return path.join(this.VS_CODE_DIR, this.SETTINGS_FILE);
	}

	/**
	 * 讀取 settings.json。VS Code 允許註解與結尾逗號；真的無法解析或讀不到時丟出錯誤，
	 * 不當成空檔，避免之後寫回時清掉使用者的設定。
	 */
	private async readSettingsFile(): Promise<{ text: string; settings: Record<string, any> }> {
		if (!this.fileService.fileExists(this.settingsPath)) {
			return { text: '', settings: {} };
		}

		const text = (await this.fileService.readBuffer(this.settingsPath)).toString('utf8').replace(/^\uFEFF/, '');
		if (!text.trim()) {
			return { text: '', settings: {} };
		}

		const errors: ParseError[] = [];
		const settings: unknown = parse(text, errors, { allowTrailingComma: true, allowEmptyContent: true });
		if (errors.length > 0 || typeof (settings ?? {}) !== 'object' || Array.isArray(settings)) {
			throw new Error('.vscode/settings.json is not valid JSON with comments; left unchanged');
		}
		return { text, settings: (settings as Record<string, any> | undefined | null) ?? {} };
	}

	/**
	 * 只改指定的鍵，其他設定、註解與排版都保留。
	 */
	private async writeSettings(text: string, changes: Record<string, unknown>): Promise<void> {
		const formattingOptions: FormattingOptions = {
			insertSpaces: !/^\t/m.test(text),
			tabSize: 2,
			eol: text.includes('\r\n') ? '\r\n' : '\n',
		};
		let updated = text;
		for (const [key, value] of Object.entries(changes)) {
			updated = applyEdits(updated, modify(updated, [key], value, { formattingOptions }));
		}
		if (updated !== text) {
			await this.fileService.writeFile(this.settingsPath, updated);
		}
	}

	/**
	 * 讀取設定值
	 * @param key 設定鍵名
	 * @param defaultValue 預設值
	 * @returns 設定值或預設值
	 */
	async readSetting<T>(key: string, defaultValue: T): Promise<T> {
		try {
			// Read-only lookup: opening an unrelated folder must not create .vscode/
			// before the user accepts Blockly project initialization.
			const { settings } = await this.readSettingsFile();

			return settings[key] !== undefined ? settings[key] : defaultValue;
		} catch (error) {
			log(`Error reading setting ${key}:`, 'error', error);
			return defaultValue;
		}
	}

	/**
	 * 更新設定值
	 * @param key 設定鍵名
	 * @param value 設定值
	 */
	async updateSetting<T>(key: string, value: T): Promise<void> {
		try {
			// 確保 .vscode 目錄存在
			await this.fileService.createDirectory(this.VS_CODE_DIR);

			const { text } = await this.readSettingsFile();
			await this.writeSettings(text, { [key]: value });
			log(`Setting updated: ${key} = ${JSON.stringify(value)}`, 'info');
		} catch (error) {
			log(`Error updating setting ${key}:`, 'error', error);
			throw error;
		}
	}

	/**
	 * 設定 PlatformIO 相關設定
	 */
	async configurePlatformIOSettings(): Promise<void> {
		try {
			// 確保 .vscode 目錄存在
			await this.fileService.createDirectory(this.VS_CODE_DIR);

			const { text, settings } = await this.readSettingsFile();
			const changes: Record<string, unknown> = {};

			// 僅在偵測到 PlatformIO provider（官方或 pioarduino 分支）時才寫入
			// platformio-ide 設定，避免在未安裝任何 provider 時污染專案的 .vscode/settings.json
			if (this.platformIOProviderDetector()) {
				changes['platformio-ide.autoOpenPlatformIOIniFile'] = false;
				changes['platformio-ide.disablePIOHomeStartup'] = true;
			} else {
				log('No PlatformIO provider detected (platformio.platformio-ide / pioarduino.pioarduino-ide); skipping platformio-ide settings', 'info');
			}

			// 確保 Singular Blockly 主題設定存在
			if (!settings['singular-blockly.theme']) {
				changes['singular-blockly.theme'] = 'light';
			}

			await this.writeSettings(text, changes);
			log('PlatformIO settings configured successfully', 'info');
		} catch (error) {
			log('Failed to configure PlatformIO settings:', 'error', error);
		}
	}

	/**
	 * 獲取當前主題設定
	 * @returns 當前主題 ('light' 或 'dark')
	 */
	async getTheme(): Promise<string> {
		return await this.readSetting<string>('singular-blockly.theme', 'light');
	}

	/**
	 * 更新主題設定
	 * @param theme 主題名稱 ('light' 或 'dark')
	 */
	async updateTheme(theme: 'light' | 'dark'): Promise<void> {
		await this.updateSetting('singular-blockly.theme', theme);
		log(`Theme updated to: ${theme}`, 'info');
	}

	/**
	 * 取得語言偏好設定
	 * @returns 語言偏好 ('auto' 或語言代碼)
	 */
	async getLanguage(): Promise<string> {
		const language = await this.readSetting<string>('singular-blockly.language', 'auto');
		if (isValidLanguage(language)) {
			return language;
		}

		log(`Invalid language preference detected: ${language}, fallback to auto`, 'warn');
		return 'auto';
	}

	/**
	 * 更新語言偏好設定
	 * @param language 語言代碼 ('auto' 或有效語言)
	 */
	async updateLanguage(language: string): Promise<void> {
		if (!isValidLanguage(language)) {
			throw new Error(`Invalid language code: ${language}`);
		}

		await this.updateSetting('singular-blockly.language', language);
		log(`Language updated to: ${language}`, 'info');
	}

	/**
	 * 解析語言偏好為實際語言代碼
	 * @param languagePreference 使用者偏好 ('auto' 或語言代碼)
	 * @returns 實際語言代碼
	 */
	resolveLanguage(languagePreference: string): SupportedLanguageCode {
		const preference = isValidLanguage(languagePreference) ? languagePreference : 'auto';
		if (preference === 'auto') {
			return this.mapVSCodeLangToBlockly(vscode.env.language);
		}

		return preference;
	}

	/**
	 * 將 VSCode 語言代碼映射到 Blockly 語言代碼
	 * @param vscodeLanguage VSCode 語言代碼
	 * @returns Blockly 語言代碼
	 */
	private mapVSCodeLangToBlockly(vscodeLanguage: string): SupportedLanguageCode {
		const languageMap: Record<string, SupportedLanguageCode> = {
			'zh-tw': 'zh-hant',
			'zh-hant': 'zh-hant',
			en: 'en',
			'en-us': 'en',
			ja: 'ja',
			es: 'es',
			'pt-br': 'pt-br',
			ru: 'ru',
			ko: 'ko',
			fr: 'fr',
			de: 'de',
			it: 'it',
			pl: 'pl',
			hu: 'hu',
			cs: 'cs',
			bg: 'bg',
			tr: 'tr',
		};

		const normalizedLang = vscodeLanguage.toLowerCase();

		if (languageMap[normalizedLang]) {
			return languageMap[normalizedLang];
		}

		const baseLang = normalizedLang.split('-')[0];
		if (languageMap[baseLang]) {
			return languageMap[baseLang];
		}

		return 'en';
	}

	/**
	 * 把積木需要的函式庫與編譯設定寫進 platformio.ini；使用者自己加的設定保留（spec 089）
	 * @param libDeps 當前需要的函式庫依賴列表
	 * @param buildFlags 當前需要的編譯標誌列表
	 * @param libLdfMode 庫連結模式
	 */
	async syncPlatformIOSettings(libDeps: string[], buildFlags: string[], libLdfMode: string | null): Promise<void> {
		try {
			const iniPath = 'platformio.ini';
			if (!this.fileService.fileExists(iniPath)) {
				log(`platformio.ini not found, cannot sync platformio settings`, 'warn');
				return;
			}

			const content = await this.fileService.readFile(iniPath);
			const updated = syncManagedSettings(content, { libDeps, buildFlags, libLdfMode });
			if (updated !== content) {
				await this.fileService.writeFile(iniPath, updated);
				log('Updated managed settings in platformio.ini', 'info', { libDeps, buildFlags, libLdfMode });
			}
		} catch (error) {
			log(`Error syncing platformio.ini settings: ${error}`, 'error');
			throw error;
		}
	}

	/**
	 * 取得自動備份時間間隔（分鐘）
	 * @returns 自動備份時間間隔，預設為 5 分鐘
	 */
	async getAutoBackupInterval(): Promise<number> {
		return this.readSetting<number>(this.AUTO_BACKUP_INTERVAL_KEY, this.DEFAULT_AUTO_BACKUP_INTERVAL);
	}

	/**
	 * 更新自動備份時間間隔
	 * @param minutes 分鐘數
	 */
	async updateAutoBackupInterval(minutes: number): Promise<void> {
		// 確保輸入值有效（至少 1 分鐘）
		const validMinutes = Math.max(1, minutes);
		await this.updateSetting(this.AUTO_BACKUP_INTERVAL_KEY, validMinutes);
		log(`Auto backup interval updated to ${validMinutes} minutes`, 'info');
	}

	/** 自動備份是否開啟（新版備份管理的「關閉」選項）；沒設定過視為開啟 */
	async getAutoBackupEnabled(): Promise<boolean> {
		return (await this.readSetting<boolean>(this.AUTO_BACKUP_ENABLED_KEY, true)) !== false;
	}

	async updateAutoBackupEnabled(enabled: boolean): Promise<void> {
		await this.updateSetting(this.AUTO_BACKUP_ENABLED_KEY, enabled);
	}
}
