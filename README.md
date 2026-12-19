# 悦享SPA · 足疗按摩会员收银管理系统 (Flask + HTML)

专为 **SPA养生馆、足疗店、中式推拿/按摩店** 打造的轻量级本地化会员与收银管理系统。
零外部 CDN 依赖（断网/内网/手机 Termux 均可流畅运行），数据库采用 Python 内置 SQLite，开箱即用。

## 快速启动

1. 安装依赖（仅需 Flask）：
```bash
pip install -r requirements.txt
# 国内镜像加速：
# pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
```

2. 运行程序：
```bash
python app.py
```

3. 浏览器访问：
打开 `http://127.0.0.1:5000`（局域网其他设备可通过本机 IP:5000 访问）。

## 默认预置数据
首次启动会自动生成 `spa_pos.db` 并写入演示数据（会员、足疗/SPA项目、技师、包间、近7个月营收流水及支出记录），方便直接体验大屏图表与全流程操作。
如需清空重置演示数据，删除 `spa_pos.db` 后重启即可。
