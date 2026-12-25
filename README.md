# 我们的旅途

唐鸿坤和黄静的旅游回忆录。微信小程序，一段旅程一册。

小程序代码在 `our-journey/`。需求说明在 `旅游回忆录小程序-需求文档.html`，开发步骤在 `docs/开发文档.md`。

## 目录

```
travel/
  README.md                      本文件
  旅游回忆录小程序-需求文档.html   产品需求
  docs/开发文档.md                打开方式、云开发、页面规则
  图片加载与上传优化-开发文档.md   图片加载和上传
  本地电脑迁移-可行性文档.md       迁到本机 Go 服务的可行性
  服务器迁移-可行性文档.md         迁到阿里云的可行性
  our-journey/                   微信小程序工程
    miniprogram/                 页面、组件、本地与云端存储
    cloudfunctions/login/        登录云函数
    database/rules.json          建议的数据库权限
    tests/rules.test.js          纯逻辑测试
```

## 能做什么

- 微信登录后查看旅程目录，按出发日期和分类浏览。
- 新建、编辑一段旅程：标题、时间、地点、想说的话、封面、照片和视频。
- 点开一段时，有封面会先停约 2 秒；正文里可以一张张看、自动播放、改简介、删除。
- 管理员可以改内容；访客主要是查看。超级用户可以在设置里分配角色和分类。
- 分享整段旅程或单张照片给微信好友。
- 设置里可以改文字大小、个人背景、入场背景，并打包下载全部旅程。

没填云环境时，数据只存在这台手机，用来先看界面。填上云环境后，登录的微信用户看的是同一本回忆录。

## 本地打开

1. 安装[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)。
2. 导入目录 `our-journey`。
3. 开发者工具会读取 `our-journey/project.config.json`。当前 AppID 已写在该文件中。
4. 基础库使用 3.5.5 或更新。
5. 云环境 ID 写在 `our-journey/miniprogram/config.js`。留空则走本机存储。

更细的界面规则见 `docs/开发文档.md`。

## 接上云开发

两个人要看到同一本，需要做完这些：

1. 在开发者工具里开通云开发，确认 `miniprogram/config.js` 里的 `envId`。
2. 上传并部署云函数 `cloudfunctions/login`，部署时选择云端安装依赖。
3. 建集合 `users`、`trips`、`photos`、`config`。权限按 `our-journey/database/rules.json` 配置。
4. `trips` 和 `photos` 不要用默认的「仅创建者可读写」，否则另一个微信会看到空目录。
5. 重新编译。`app.js` 发现 `envId` 后会初始化云开发。

建议先不要发布成可被搜索的正式版。`sitemap.json` 已禁止索引。

## 测试

逻辑测试不依赖开发者工具：

```bash
cd our-journey
node tests/rules.test.js
```

## 说明

这是私人回忆录。仓库里有小程序 AppID 和云环境 ID，没有 AppSecret。AppSecret 不要写进小程序，也不要提交到仓库。
