# addonmanager

[![GitHub stars](https://img.shields.io/github/stars/gamelist1990/addonmanager?style=social)](https://github.com/gamelist1990/addonmanager/stargazers)
[![License](https://img.shields.io/github/license/gamelist1990/addonmanager?color=blue)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/gamelist1990/addonmanager)](https://github.com/gamelist1990/addonmanager/commits/main)

[![Vue](https://img.shields.io/badge/Vue-3.0%2B-41B883?logo=vue.js&logoColor=white)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-4.0%2B-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Rust](https://img.shields.io/badge/Rust-1.50%2B-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Vite](https://img.shields.io/badge/Vite-3%2B-646cff?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tauri](https://img.shields.io/badge/Tauri-%E2%9C%93-0ea5a4?logo=tauri&logoColor=white)](https://tauri.app/)
[![Node.js](https://img.shields.io/badge/Node.js-16%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Python](https://img.shields.io/badge/Python-3.9%2B-blue?logo=python)](https://www.python.org/)

このリポジトリはデスクトップアプリケーション「addonmanager」のソースコードです。フロントエンドは Vue 3 + TypeScript（Vite）、バックエンドは Tauri を使った Rust バイナリで構成されています。シンプルなパッケージ管理／アドオン管理ツールを目指すプロジェクトのテンプレート兼実装です。

## 概要
- フロントエンド: Vue 3  + TypeScript + Vite
- デスクトップラッパー: Tauri（Rust）
- 目的: ゲームやアプリケーション向けのアドオン／パック管理を行う GUI ツール

## 特長
- 軽量なネイティブデスクトップアプリ（Tauri）
- モダンなフロントエンド（Vue 3 + TypeScript）による拡張可能な UI
- Rust 側でのネイティブ機能やファイル操作の実装

## リポジトリ構成（主要ファイル）
- `src/` - フロントエンド（Vue コンポーネント、TypeScript スクリプト、スタイル）
- `public/` - 静的アセット
- `src-tauri/` - Tauri / Rust サイドのコードと設定（`src/`, `Cargo.toml`, `tauri.conf.json` など）
- `package.json`, `tsconfig.json`, `vite.config.ts` - フロントエンドのビルド設定

## 開発環境セットアップ（Windows）
事前準備:
- Node.js（推奨: LTS）
- Rust と Cargo（rustup 経由でインストール）
- Tauri のネイティブ依存（Windows の場合は Visual Studio Build Tools、WebView2 など）

インストールと実行（PowerShell 例）:
```powershell
# 依存インストール
npm install

# 開発モード（フロントエンドのホットリロード + Tauri）
npm run tauri:dev

# ビルド（配布用バイナリを作る）
npm run build
``` 

（プロジェクトのスクリプト名は `package.json` に従ってください。Windows 環境では追加の Tauri 前提条件が必要になる場合があります。）

## 貢献と注意点
- 小さい変更から歓迎します。フロントエンドは TypeScript で型安全に保ってください。
- ネイティブ側（`src-tauri/`）の変更はビルドやランタイム権限に注意してください。

## ライセンス
MITTTTTTTTTTTTTTTTT です。

---

作成者: Coplipt
