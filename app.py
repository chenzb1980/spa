import os
import csv
import io
import sqlite3
import datetime
import random
from flask import Flask, render_template, request, jsonify, Response, send_file

app = Flask(__name__)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "spa_pos.db")

EXPENSE_CATEGORIES = [
    "精油相关采购",
    "布草",
    "布草洗涤费用",
    "房租",
    "水费",
    "电费",
    "茶水饮料水果小吃",
    "员工工资",
    "员工餐",
    "按摩师保底/提成发放",
    "其他杂费",
]


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    c = conn.cursor()

    c.executescript("""
    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
    );

    CREATE TABLE IF NOT EXISTS member_levels (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        discount REAL DEFAULT 1.0,
        min_recharge REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_no TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        gender TEXT DEFAULT '女',
        level_id INTEGER DEFAULT 1,
        balance REAL DEFAULT 0.0,
        points INTEGER DEFAULT 0,
        total_spent REAL DEFAULT 0.0,
        remark TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (level_id) REFERENCES member_levels(id)
    );

    CREATE TABLE IF NOT EXISTS member_times_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        member_id INTEGER NOT NULL,
        card_name TEXT NOT NULL,
        service_id INTEGER,
        total_times INTEGER NOT NULL,
        remaining_times INTEGER NOT NULL,
        price REAL DEFAULT 0.0,
        expire_date TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (member_id) REFERENCES members(id)
    );

    CREATE TABLE IF NOT EXISTS services (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        item_type TEXT DEFAULT '服务项目',
        duration INTEGER DEFAULT 60,
        price REAL NOT NULL,
        member_price REAL NOT NULL,
        commission REAL DEFAULT 30.0,
        stock INTEGER DEFAULT 999,
        status INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS technicians (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        gender TEXT DEFAULT '女',
        specialty TEXT DEFAULT '足疗/SPA',
        phone TEXT DEFAULT '',
        status TEXT DEFAULT '空闲'
    );

    CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        room_type TEXT DEFAULT '双人足浴房',
        status TEXT DEFAULT '空闲',
        current_order_info TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_no TEXT UNIQUE NOT NULL,
        order_type TEXT NOT NULL, -- '商品消费', '快速消费', '计次消费', '会员充值', '退单退卡'
        member_id INTEGER,
        member_name TEXT DEFAULT '散客',
        room_id INTEGER,
        room_name TEXT DEFAULT '',
        tech_id INTEGER,
        tech_name TEXT DEFAULT '',
        commission REAL DEFAULT 0.0,
        total_amount REAL DEFAULT 0.0,
        paid_amount REAL DEFAULT 0.0,
        payment_method TEXT DEFAULT '微信支付',
        items_summary TEXT DEFAULT '',
        status TEXT DEFAULT '已完成', -- '已完成', '已撤单'
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        amount REAL NOT NULL,
        operator TEXT DEFAULT '店长',
        remark TEXT DEFAULT '',
        expense_date TEXT NOT NULL,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS marketing_campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        campaign_type TEXT NOT NULL, -- '充值满赠', '计次套餐', '优惠券'
        rule_desc TEXT NOT NULL,
        recharge_threshold REAL DEFAULT 0,
        bonus_amount REAL DEFAULT 0,
        times_count INTEGER DEFAULT 0,
        price REAL DEFAULT 0,
        status INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS shifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        operator TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        cash_total REAL DEFAULT 0,
        wechat_total REAL DEFAULT 0,
        alipay_total REAL DEFAULT 0,
        balance_deduct REAL DEFAULT 0,
        recharge_total REAL DEFAULT 0,
        refund_total REAL DEFAULT 0,
        order_count INTEGER DEFAULT 0,
        remark TEXT DEFAULT ''
    );
    """)

    # Seed initial data if empty
    if c.execute("SELECT COUNT(*) FROM settings").fetchone()[0] == 0:
        default_settings = [
            ("store_name", "悦享云境 · SPA足疗养生馆"),
            ("store_phone", "024-88669988"),
            ("store_address", "沈阳市和平区太原街万达广场B座3楼"),
            ("wechat_appid", "wx8a9f2c1045b7d9e0"),
            ("wechat_notice_enabled", "1"),
            ("wechat_welcome_msg", "欢迎光临悦享云境SPA！凭电子会员卡享项目专属折扣与积分好礼。"),
            ("operator_name", "前台值班-小雅"),
        ]
        c.executemany("INSERT INTO settings (key, value) VALUES (?, ?)", default_settings)

    if c.execute("SELECT COUNT(*) FROM member_levels").fetchone()[0] == 0:
        levels = [
            ("普通会员", 0.95, 0),
            ("白银贵宾", 0.90, 1000),
            ("黄金尊享", 0.85, 3000),
            ("黑金至尊", 0.78, 8000),
        ]
        c.executemany("INSERT INTO member_levels (name, discount, min_recharge) VALUES (?, ?, ?)", levels)

    if c.execute("SELECT COUNT(*) FROM services").fetchone()[0] == 0:
        services = [
            ("古法中药足浴(60分钟)", "足疗养生", "服务项目", 60, 128, 108, 35, 999),
            ("泰式古法足部SPA(70分钟)", "足疗养生", "服务项目", 70, 168, 148, 45, 999),
            ("中式全身经络推拿(60分钟)", "中式按摩", "服务项目", 60, 188, 158, 55, 999),
            ("肩颈腰背深度理疗(45分钟)", "中式按摩", "服务项目", 45, 138, 118, 40, 999),
            ("法国芳香精油开背SPA(80分钟)", "精油SPA", "服务项目", 80, 298, 258, 85, 999),
            ("火山热石能量舒缓SPA(90分钟)", "精油SPA", "服务项目", 90, 368, 318, 105, 999),
            ("头疗采耳解压套餐(45分钟)", "特色理疗", "服务项目", 45, 118, 98, 35, 999),
            ("草本艾灸足浴包(10袋装)", "店内商品", "零售商品", 0, 68, 58, 8, 85),
            ("进口甜杏仁按摩精油(100ml)", "店内商品", "零售商品", 0, 158, 138, 15, 42),
            ("陈皮老白茶养生壶", "茶水饮品", "零售商品", 0, 38, 28, 3, 120),
        ]
        c.executemany(
            "INSERT INTO services (name, category, item_type, duration, price, member_price, commission, stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            services,
        )

    if c.execute("SELECT COUNT(*) FROM technicians").fetchone()[0] == 0:
        techs = [
            ("01", "林舒雅", "女", "精油SPA / 芳疗", "13800138001", "空闲"),
            ("02", "苏晚晴", "女", "古法足浴 / 采耳", "13800138002", "上钟中"),
            ("06", "陈志强", "男", "中式推拿 / 正骨理疗", "13800138006", "空闲"),
            ("08", "安娜", "女", "泰式SPA / 热石", "13800138008", "空闲"),
            ("09", "周明月", "女", "肩颈调理 / 足疗", "13800138009", "休息"),
        ]
        c.executemany(
            "INSERT INTO technicians (code, name, gender, specialty, phone, status) VALUES (?, ?, ?, ?, ?, ?)",
            techs,
        )

    if c.execute("SELECT COUNT(*) FROM rooms").fetchone()[0] == 0:
        rooms = [
            ("竹韵阁(101)", "VIP精油SPA房", "空闲", ""),
            ("兰亭轩(102)", "双人足浴雅间", "使用中", "苏晚晴(02号) · 古法中药足浴"),
            ("松风居(103)", "中式推拿单人间", "空闲", ""),
            ("听雨阁(105)", "泰式VIP套房", "空闲", ""),
            ("云水间(106)", "三人足疗包厢", "待清理", ""),
            ("大厅足浴1号位", "大厅舒享区", "空闲", ""),
        ]
        c.executemany(
            "INSERT INTO rooms (name, room_type, status, current_order_info) VALUES (?, ?, ?, ?)",
            rooms,
        )

    if c.execute("SELECT COUNT(*) FROM marketing_campaigns").fetchone()[0] == 0:
        campaigns = [
            ("新客首充特惠", "充值满赠", "单笔充值满 1000 元赠送 150 元余额", 1000, 150, 0, 0),
            ("黄金贵宾储值礼", "充值满赠", "单笔充值满 3000 元赠送 600 元余额", 3000, 600, 0, 0),
            ("古法足浴10次尊享卡", "计次套餐", "包含10次古法中药足浴(60分钟)，有效期1年", 0, 0, 10, 880),
            ("精油开背6次解压卡", "计次套餐", "包含6次法国芳香精油开背SPA，立省400元", 0, 0, 6, 1380),
            ("沉睡会员50元代金券", "优惠券", "30天未到店会员满150元立减50元", 0, 50, 0, 0),
        ]
        c.executemany(
            "INSERT INTO marketing_campaigns (title, campaign_type, rule_desc, recharge_threshold, bonus_amount, times_count, price) VALUES (?, ?, ?, ?, ?, ?, ?)",
            campaigns,
        )

    if c.execute("SELECT COUNT(*) FROM members").fetchone()[0] == 0:
        now = datetime.datetime.now()
        seed_members = [
            ("VIP8001", "张婉清", "13940011223", "女", 3, 2680.0, 1450, 4200.0, "偏爱轻柔力度，喜欢薰衣草精油", (now - datetime.timedelta(days=120)).strftime("%Y-%m-%d %H:%M:%S")),
            ("VIP8002", "李建国", "13840223344", "男", 4, 5420.0, 3200, 9800.0, "颈椎受力较重，常点06号技师", (now - datetime.timedelta(days=95)).strftime("%Y-%m-%d %H:%M:%S")),
            ("VIP8003", "王思琪", "15040119988", "女", 2, 860.0, 520, 1560.0, "周末常来足疗", (now - datetime.timedelta(days=45)).strftime("%Y-%m-%d %H:%M:%S")),
            ("VIP8004", "赵明轩", "18640556677", "男", 2, 1120.0, 680, 1980.0, "不喝凉茶，需温白开", (now - datetime.timedelta(days=15)).strftime("%Y-%m-%d %H:%M:%S")),
            ("VIP8005", "刘雨桐", "13700018899", "女", 1, 350.0, 200, 580.0, "美团转介绍新客", (now - datetime.timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S")),
            ("VIP8006", "陈浩然", "13591234567", "男", 3, 1980.0, 900, 2100.0, "偏好热石SPA", now.strftime("%Y-%m-%d %H:%M:%S")),
        ]
        c.executemany(
            "INSERT INTO members (card_no, name, phone, gender, level_id, balance, points, total_spent, remark, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            seed_members,
        )

        # Times cards for members
        exp = (now + datetime.timedelta(days=300)).strftime("%Y-%m-%d")
        c.executemany(
            "INSERT INTO member_times_cards (member_id, card_name, service_id, total_times, remaining_times, price, expire_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (1, "古法足浴10次尊享卡", 1, 10, 6, 880, exp, (now - datetime.timedelta(days=40)).strftime("%Y-%m-%d %H:%M:%S")),
                (2, "精油开背6次解压卡", 5, 6, 4, 1380, exp, (now - datetime.timedelta(days=25)).strftime("%Y-%m-%d %H:%M:%S")),
                (3, "古法足浴10次尊享卡", 1, 10, 8, 880, exp, (now - datetime.timedelta(days=10)).strftime("%Y-%m-%d %H:%M:%S")),
            ],
        )

    if c.execute("SELECT COUNT(*) FROM orders").fetchone()[0] == 0:
        now = datetime.datetime.now()
        rng = random.Random(42)
        seed_orders = []
        seq = 1001
        # Past 6 months historical orders for rich chart
        for m_offset in range(6, 0, -1):
            dt = now - datetime.timedelta(days=m_offset * 30)
            for _ in range(rng.randint(5, 9)):
                d_time = dt + datetime.timedelta(days=rng.randint(0, 20), hours=rng.randint(10, 21))
                ts = d_time.strftime("%Y-%m-%d %H:%M:%S")
                otype = rng.choice(["商品消费", "商品消费", "会员充值", "快速消费"])
                if otype == "会员充值":
                    amt = rng.choice([500, 1000, 2000, 3000])
                    seed_orders.append((
                        f"ORD{seq}", "会员充值", rng.randint(1, 4), rng.choice(["张婉清", "李建国", "王思琪", "赵明轩"]),
                        None, "", None, "", 0, amt, amt, rng.choice(["微信支付", "支付宝"]), f"会员储值充值 ¥{amt}", "已完成", ts
                    ))
                else:
                    amt = rng.choice([128, 168, 188, 258, 318, 368])
                    comm = round(amt * 0.28, 1)
                    tech_name = rng.choice(["林舒雅", "苏晚晴", "陈志强", "安娜"])
                    seed_orders.append((
                        f"ORD{seq}", otype, rng.randint(1, 4), rng.choice(["张婉清", "李建国", "王思琪", "散客"]),
                        1, "竹韵阁(101)", 1, tech_name, comm, amt, amt, rng.choice(["会员余额", "微信支付", "支付宝"]),
                        rng.choice(["古法中药足浴(60分钟)", "法国芳香精油开背SPA(80分钟)", "中式全身经络推拿(60分钟)"]), "已完成", ts
                    ))
                seq += 1

        # Yesterday orders
        yest = now - datetime.timedelta(days=1)
        y_orders = [
            (f"ORD{seq}", "会员充值", 5, "刘雨桐", None, "", None, "", 0, 1000, 1000, "微信支付", "新客首充 ¥1000 (赠150)", "已完成", yest.strftime("%Y-%m-%d 14:20:00")),
            (f"ORD{seq+1}", "商品消费", 1, "张婉清", 1, "竹韵阁(101)", 1, "林舒雅", 85, 258, 258, "会员余额", "法国芳香精油开背SPA(80分钟) x1", "已完成", yest.strftime("%Y-%m-%d 16:45:00")),
            (f"ORD{seq+2}", "商品消费", None, "散客", 3, "松风居(103)", 3, "陈志强", 55, 188, 188, "支付宝", "中式全身经络推拿(60分钟) x1", "已完成", yest.strftime("%Y-%m-%d 19:10:00")),
            (f"ORD{seq+3}", "计次消费", 3, "王思琪", 2, "兰亭轩(102)", 2, "苏晚晴", 35, 0, 0, "计次卡扣除", "古法足浴10次尊享卡 扣1次", "已完成", yest.strftime("%Y-%m-%d 20:30:00")),
        ]
        seq += 4

        # Today orders
        t_orders = [
            (f"ORD{seq}", "会员充值", 6, "陈浩然", None, "", None, "", 0, 2000, 2000, "微信支付", "会员充值 ¥2000", "已完成", now.strftime("%Y-%m-%d 10:35:00")),
            (f"ORD{seq+1}", "商品消费", 2, "李建国", 4, "听雨阁(105)", 4, "安娜", 105, 318, 318, "会员余额", "火山热石能量舒缓SPA(90分钟) x1", "已完成", now.strftime("%Y-%m-%d 11:50:00")),
            (f"ORD{seq+2}", "快速消费", None, "散客", 6, "大厅足浴1号位", 2, "苏晚晴", 35, 128, 128, "现金", "快速收银 · 足浴项目", "已完成", now.strftime("%Y-%m-%d 13:15:00")),
        ]

        c.executemany(
            """INSERT INTO orders (order_no, order_type, member_id, member_name, room_id, room_name,
               tech_id, tech_name, commission, total_amount, paid_amount, payment_method, items_summary, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            seed_orders + y_orders + t_orders,
        )

    if c.execute("SELECT COUNT(*) FROM expenses").fetchone()[0] == 0:
        now = datetime.datetime.now()
        exps = []
        rng_e = random.Random(99)
        y, m = now.year, now.month
        for offset in range(5, 0, -1):
            mm = m - offset
            yy = y
            while mm <= 0:
                mm += 12
                yy -= 1
            ym = f"{yy:04d}-{mm:02d}"
            ts = f"{ym}-15 18:00:00"
            exps.extend([
                ("房租", 6500.0, "店长", f"{mm}月门店房租", f"{ym}-01", ts),
                ("电费", round(rng_e.uniform(620, 980), 2), "店长", f"{mm}月门店电费", f"{ym}-05", ts),
                ("水费", round(rng_e.uniform(180, 320), 2), "店长", f"{mm}月门店水费", f"{ym}-05", ts),
                ("精油相关采购", round(rng_e.uniform(450, 820), 2), "店长", "常规精油与耗材补货", f"{ym}-10", ts),
                ("布草洗涤费用", round(rng_e.uniform(280, 460), 2), "前台-小雅", "布草浴巾干洗月结", f"{ym}-18", ts),
                ("茶水饮料水果小吃", round(rng_e.uniform(240, 420), 2), "前台-小雅", "客人茶饮与水果点心", f"{ym}-20", ts),
                ("员工餐", round(rng_e.uniform(900, 1300), 2), "店长", "员工日常工作餐", f"{ym}-25", ts),
                ("员工工资", 4500.0, "店长", "前台与保洁底薪发放", f"{ym}-28", ts),
            ])
        exps.extend([
            ("房租", 6500.0, "店长", "本月门店房租", now.strftime("%Y-%m-01"), now.strftime("%Y-%m-%d %H:%M:%S")),
            ("电费", 760.0, "店长", "本月门店电费", now.strftime("%Y-%m-05"), now.strftime("%Y-%m-%d %H:%M:%S")),
            ("水费", 235.0, "店长", "本月门店水费", now.strftime("%Y-%m-05"), now.strftime("%Y-%m-%d %H:%M:%S")),
            ("精油相关采购", 680.0, "店长", "补货薰衣草/甜杏仁精油及一次性床单", (now - datetime.timedelta(days=3)).strftime("%Y-%m-%d"), now.strftime("%Y-%m-%d %H:%M:%S")),
            ("布草洗涤费用", 320.0, "前台-小雅", "本周浴巾、浴服干洗结算", (now - datetime.timedelta(days=1)).strftime("%Y-%m-%d"), now.strftime("%Y-%m-%d %H:%M:%S")),
            ("茶水饮料水果小吃", 145.0, "前台-小雅", "采购时令水果与陈皮养生茶", now.strftime("%Y-%m-%d"), now.strftime("%Y-%m-%d %H:%M:%S")),
        ])
        c.executemany(
            "INSERT INTO expenses (category, amount, operator, remark, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            exps,
        )

    conn.commit()
    conn.close()


def gen_order_no():
    return "SPA" + datetime.datetime.now().strftime("%Y%m%d%H%M%S") + str(random.randint(10, 99))


# ==================== 页面路由 ====================
@app.route("/")
def index():
    return render_template("index.html")


# ==================== 首页仪表盘 API ====================
@app.route("/api/dashboard")
def api_dashboard():
    conn = get_db()
    c = conn.cursor()
    now = datetime.datetime.now()
    today_str = now.strftime("%Y-%m-%d")
    yest_str = (now - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    month_str = now.strftime("%Y-%m")

    def calc_period(prefix):
        new_members = c.execute(
            "SELECT COUNT(*) FROM members WHERE created_at LIKE ?", (prefix + "%",)
        ).fetchone()[0]

        recharge = c.execute(
            "SELECT COALESCE(SUM(paid_amount), 0) FROM orders WHERE status='已完成' AND order_type='会员充值' AND created_at LIKE ?",
            (prefix + "%",),
        ).fetchone()[0]

        sales = c.execute(
            "SELECT COALESCE(SUM(paid_amount), 0) FROM orders WHERE status='已完成' AND order_type IN ('商品消费','快速消费','计次购卡') AND created_at LIKE ?",
            (prefix + "%",),
        ).fetchone()[0]

        refund = c.execute(
            "SELECT COALESCE(SUM(ABS(paid_amount)), 0) FROM orders WHERE (status='已撤单' OR order_type='退单退卡') AND created_at LIKE ?",
            (prefix + "%",),
        ).fetchone()[0]

        # 实收总收入 = 充值现金流 + 非余额支付的销售额 - 退单退卡
        cash_sales = c.execute(
            "SELECT COALESCE(SUM(paid_amount), 0) FROM orders WHERE status='已完成' AND order_type IN ('商品消费','快速消费','计次购卡') AND payment_method != '会员余额' AND created_at LIKE ?",
            (prefix + "%",),
        ).fetchone()[0]
        total_income = round(recharge + cash_sales - refund, 2)

        return {
            "new_members": int(new_members),
            "recharge": round(float(recharge), 2),
            "sales": round(float(sales), 2),
            "refund": round(float(refund), 2),
            "total_income": round(float(total_income), 2),
        }

    summary = {
        "yesterday": calc_period(yest_str),
        "today": calc_period(today_str),
        "month": calc_period(month_str),
    }

    # 近7个月趋势数据 (YYYY-MM)
    months = []
    y, m = now.year, now.month
    for i in range(6, -1, -1):
        mm = m - i
        yy = y
        while mm <= 0:
            mm += 12
            yy -= 1
        months.append(f"{yy:04d}-{mm:02d}")

    trend = []
    for ym in months:
        p = calc_period(ym)
        p["month"] = ym
        trend.append(p)

    # 门店基本状态
    active_rooms = c.execute("SELECT COUNT(*) FROM rooms WHERE status='使用中'").fetchone()[0]
    total_rooms = c.execute("SELECT COUNT(*) FROM rooms").fetchone()[0]
    busy_techs = c.execute("SELECT COUNT(*) FROM technicians WHERE status='上钟中'").fetchone()[0]
    total_members = c.execute("SELECT COUNT(*) FROM members").fetchone()[0]
    store_name = c.execute("SELECT value FROM settings WHERE key='store_name'").fetchone()

    conn.close()
    return jsonify({
        "summary": summary,
        "trend": trend,
        "meta": {
            "active_rooms": active_rooms,
            "total_rooms": total_rooms,
            "busy_techs": busy_techs,
            "total_members": total_members,
            "store_name": store_name["value"] if store_name else "悦享SPA会员系统",
        }
    })


# ==================== 会员管理 API ====================
@app.route("/api/members", methods=["GET", "POST"])
def api_members():
    conn = get_db()
    c = conn.cursor()
    if request.method == "GET":
        q = request.args.get("q", "").strip()
        sql = """
            SELECT m.*, l.name AS level_name, l.discount
            FROM members m
            LEFT JOIN member_levels l ON m.level_id = l.id
        """
        params = []
        if q:
            sql += " WHERE m.name LIKE ? OR m.phone LIKE ? OR m.card_no LIKE ?"
            like = f"%{q}%"
            params = [like, like, like]
        sql += " ORDER BY m.id DESC"
        rows = [dict(r) for r in c.execute(sql, params).fetchall()]
        for r in rows:
            cards = c.execute(
                "SELECT * FROM member_times_cards WHERE member_id=? AND remaining_times > 0 ORDER BY id DESC",
                (r["id"],),
            ).fetchall()
            r["times_cards"] = [dict(tc) for tc in cards]
        conn.close()
        return jsonify(rows)

    data = request.json or {}
    name = data.get("name", "").strip()
    phone = data.get("phone", "").strip()
    if not name or not phone:
        conn.close()
        return jsonify({"error": "姓名和手机号不能为空"}), 400

    card_no = data.get("card_no", "").strip() or ("VIP" + datetime.datetime.now().strftime("%m%d%H%M%S"))
    gender = data.get("gender", "女")
    level_id = int(data.get("level_id", 1))
    init_balance = float(data.get("balance", 0) or 0)
    remark = data.get("remark", "").strip()
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    try:
        c.execute(
            """INSERT INTO members (card_no, name, phone, gender, level_id, balance, points, total_spent, remark, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)""",
            (card_no, name, phone, gender, level_id, init_balance, int(init_balance), remark, now_str),
        )
        member_id = c.lastrowid
        if init_balance > 0:
            c.execute(
                """INSERT INTO orders (order_no, order_type, member_id, member_name, total_amount, paid_amount, payment_method, items_summary, status, created_at)
                   VALUES (?, '会员充值', ?, ?, ?, ?, ?, ?, '已完成', ?)""",
                (gen_order_no(), member_id, name, init_balance, init_balance, data.get("payment_method", "微信支付"), f"开卡首充 ¥{init_balance}", now_str),
            )
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"error": "会员卡号已存在"}), 400
    conn.close()
    return jsonify({"id": member_id, "card_no": card_no, "message": "新增会员成功"})


@app.route("/api/members/<int:member_id>/recharge", methods=["POST"])
def api_member_recharge(member_id):
    data = request.json or {}
    amount = float(data.get("amount", 0) or 0)
    bonus = float(data.get("bonus", 0) or 0)
    payment_method = data.get("payment_method", "微信支付")
    remark = data.get("remark", "").strip()
    if amount <= 0:
        return jsonify({"error": "充值金额必须大于0"}), 400

    conn = get_db()
    c = conn.cursor()
    m = c.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
    if not m:
        conn.close()
        return jsonify({"error": "会员不存在"}), 404

    add_total = amount + bonus
    new_balance = round(m["balance"] + add_total, 2)
    new_points = m["points"] + int(amount)

    # 自动升级等级
    levels = c.execute("SELECT * FROM member_levels ORDER BY min_recharge DESC").fetchall()
    new_level_id = m["level_id"]
    for lv in levels:
        if amount >= lv["min_recharge"] and lv["id"] > new_level_id:
            new_level_id = lv["id"]
            break

    c.execute(
        "UPDATE members SET balance=?, points=?, level_id=? WHERE id=?",
        (new_balance, new_points, new_level_id, member_id),
    )
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    summary = f"会员充值 ¥{amount:.2f}" + (f" (赠送 ¥{bonus:.2f})" if bonus > 0 else "") + (f" · {remark}" if remark else "")
    c.execute(
        """INSERT INTO orders (order_no, order_type, member_id, member_name, total_amount, paid_amount, payment_method, items_summary, status, created_at)
           VALUES (?, '会员充值', ?, ?, ?, ?, ?, ?, '已完成', ?)""",
        (gen_order_no(), member_id, m["name"], add_total, amount, payment_method, summary, now_str),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "充值成功", "new_balance": new_balance})


@app.route("/api/members/<int:member_id>/buy_times_card", methods=["POST"])
def api_buy_times_card(member_id):
    data = request.json or {}
    card_name = data.get("card_name", "").strip()
    total_times = int(data.get("total_times", 0) or 0)
    price = float(data.get("price", 0) or 0)
    payment_method = data.get("payment_method", "微信支付")
    expire_days = int(data.get("expire_days", 365) or 365)
    if not card_name or total_times <= 0:
        return jsonify({"error": "请填写完整的计次卡名称与次数"}), 400

    conn = get_db()
    c = conn.cursor()
    m = c.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
    if not m:
        conn.close()
        return jsonify({"error": "会员不存在"}), 404

    if payment_method == "会员余额":
        if m["balance"] < price:
            conn.close()
            return jsonify({"error": f"会员余额不足（当前余额 ¥{m['balance']:.2f}）"}), 400
        c.execute("UPDATE members SET balance=balance-?, total_spent=total_spent+? WHERE id=?", (price, price, member_id))

    now = datetime.datetime.now()
    now_str = now.strftime("%Y-%m-%d %H:%M:%S")
    exp = (now + datetime.timedelta(days=expire_days)).strftime("%Y-%m-%d")

    c.execute(
        """INSERT INTO member_times_cards (member_id, card_name, total_times, remaining_times, price, expire_date, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (member_id, card_name, total_times, total_times, price, exp, now_str),
    )
    c.execute(
        """INSERT INTO orders (order_no, order_type, member_id, member_name, total_amount, paid_amount, payment_method, items_summary, status, created_at)
           VALUES (?, '计次购卡', ?, ?, ?, ?, ?, ?, '已完成', ?)""",
        (gen_order_no(), member_id, m["name"], price, price, payment_method, f"办理计次卡：{card_name} ({total_times}次)", now_str),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "计次卡办理成功"})


@app.route("/api/members/<int:member_id>/history")
def api_member_history(member_id):
    conn = get_db()
    rows = [dict(r) for r in conn.execute(
        "SELECT * FROM orders WHERE member_id=? ORDER BY id DESC LIMIT 50", (member_id,)
    ).fetchall()]
    conn.close()
    return jsonify(rows)


# ==================== 消费收银 API ====================
@app.route("/api/checkout", methods=["POST"])
def api_checkout():
    data = request.json or {}
    order_type = data.get("order_type", "商品消费")  # '商品消费' or '快速消费'
    member_id = data.get("member_id")
    room_id = data.get("room_id")
    tech_id = data.get("tech_id")
    payment_method = data.get("payment_method", "微信支付")
    items = data.get("items", [])  # [{service_id, qty}]
    quick_amount = float(data.get("quick_amount", 0) or 0)
    quick_remark = data.get("remark", "").strip()
    extra_discount = float(data.get("extra_discount", 0) or 0)
    rounding_amount = float(data.get("rounding_amount", 0) or 0)
    coupon_name = data.get("coupon_name", "").strip()
    activity_name = data.get("activity_name", "").strip()
    received_amount = float(data.get("received_amount", 0) or 0)
    change_amount = float(data.get("change_amount", 0) or 0)

    conn = get_db()
    c = conn.cursor()

    member = None
    member_name = "散客"
    discount = 1.0
    if member_id:
        member = c.execute(
            "SELECT m.*, l.discount FROM members m LEFT JOIN member_levels l ON m.level_id=l.id WHERE m.id=?",
            (member_id,),
        ).fetchone()
        if not member:
            conn.close()
            return jsonify({"error": "未找到该会员"}), 404
        member_name = member["name"]
        discount = member["discount"] or 1.0

    room_name = ""
    if room_id:
        r = c.execute("SELECT name FROM rooms WHERE id=?", (room_id,)).fetchone()
        if r:
            room_name = r["name"]

    tech_name = ""
    if tech_id:
        t = c.execute("SELECT name FROM technicians WHERE id=?", (tech_id,)).fetchone()
        if t:
            tech_name = t["name"]

    total_amount = 0.0
    paid_amount = 0.0
    commission = 0.0
    summary_parts = []

    if order_type == "快速消费":
        if quick_amount <= 0:
            conn.close()
            return jsonify({"error": "消费金额必须大于0"}), 400
        total_amount = quick_amount
        paid_amount = round(quick_amount * discount, 2) if member else quick_amount
        commission = round(paid_amount * 0.28, 2) if tech_id else 0.0
        summary_parts.append(quick_remark or "快速收银消费")
    else:
        if not items:
            conn.close()
            return jsonify({"error": "请至少选择一个服务项目或商品"}), 400
        for it in items:
            sid = int(it["service_id"])
            qty = int(it.get("qty", 1))
            svc = c.execute("SELECT * FROM services WHERE id=?", (sid,)).fetchone()
            if not svc:
                continue
            unit_price = svc["member_price"] if member else svc["price"]
            total_amount += svc["price"] * qty
            paid_amount += unit_price * qty
            commission += svc["commission"] * qty
            summary_parts.append(f"{svc['name']} x{qty}")
            if svc["item_type"] == "零售商品":
                c.execute("UPDATE services SET stock=MAX(0, stock-?) WHERE id=?", (qty, sid))

    # 应用收银台确认弹窗中的优惠券/全场活动/抹零
    paid_amount = max(0.0, round(paid_amount - extra_discount - rounding_amount, 2))
    total_amount = round(total_amount, 2)
    commission = round(commission, 2)

    promo_notes = []
    if coupon_name:
        promo_notes.append(f"券:{coupon_name}")
    if activity_name:
        promo_notes.append(f"活动:{activity_name}")
    if rounding_amount > 0:
        promo_notes.append(f"抹零¥{rounding_amount:.2f}")
    if change_amount > 0:
        promo_notes.append(f"实收¥{received_amount:.2f}/找零¥{change_amount:.2f}")
    if promo_notes:
        summary_parts.append("[" + " ".join(promo_notes) + "]")

    if payment_method == "会员余额":
        if not member:
            conn.close()
            return jsonify({"error": "散客无法使用会员余额支付"}), 400
        if member["balance"] < paid_amount:
            conn.close()
            return jsonify({"error": f"会员余额不足（当前 ¥{member['balance']:.2f}，需付 ¥{paid_amount:.2f}）"}), 400
        c.execute(
            "UPDATE members SET balance=ROUND(balance-?, 2), total_spent=ROUND(total_spent+?, 2), points=points+? WHERE id=?",
            (paid_amount, paid_amount, int(paid_amount), member_id),
        )
    elif payment_method == "积分抵扣":
        if not member:
            conn.close()
            return jsonify({"error": "散客无法使用积分抵扣"}), 400
        need_points = int(round(paid_amount * 10))
        if member["points"] < need_points:
            conn.close()
            return jsonify({"error": f"会员积分不足（当前 {member['points']} 积分，需 {need_points} 积分，10积分=¥1）"}), 400
        c.execute(
            "UPDATE members SET points=points-?, total_spent=ROUND(total_spent+?, 2) WHERE id=?",
            (need_points, paid_amount, member_id),
        )
    elif member:
        c.execute(
            "UPDATE members SET total_spent=ROUND(total_spent+?, 2), points=points+? WHERE id=?",
            (paid_amount, int(paid_amount), member_id),
        )

    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    order_no = gen_order_no()
    c.execute(
        """INSERT INTO orders (order_no, order_type, member_id, member_name, room_id, room_name,
           tech_id, tech_name, commission, total_amount, paid_amount, payment_method, items_summary, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '已完成', ?)""",
        (order_no, order_type, member_id, member_name, room_id, room_name,
         tech_id, tech_name, commission, total_amount, paid_amount, payment_method,
         "；".join(summary_parts), now_str),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "收银结账成功", "order_no": order_no, "paid_amount": paid_amount, "change_amount": change_amount})


@app.route("/api/times_consume", methods=["POST"])
def api_times_consume():
    data = request.json or {}
    card_id = int(data.get("card_id", 0) or 0)
    count = int(data.get("count", 1) or 1)
    tech_id = data.get("tech_id")
    room_id = data.get("room_id")

    if card_id <= 0 or count <= 0:
        return jsonify({"error": "请选择有效的计次卡和扣次数量"}), 400

    conn = get_db()
    c = conn.cursor()
    tc = c.execute("SELECT * FROM member_times_cards WHERE id=?", (card_id,)).fetchone()
    if not tc or tc["remaining_times"] < count:
        conn.close()
        return jsonify({"error": "计次卡剩余次数不足"}), 400

    m = c.execute("SELECT * FROM members WHERE id=?", (tc["member_id"],)).fetchone()
    tech_name = ""
    if tech_id:
        t = c.execute("SELECT name FROM technicians WHERE id=?", (tech_id,)).fetchone()
        if t:
            tech_name = t["name"]
    room_name = ""
    if room_id:
        r = c.execute("SELECT name FROM rooms WHERE id=?", (room_id,)).fetchone()
        if r:
            room_name = r["name"]

    c.execute(
        "UPDATE member_times_cards SET remaining_times=remaining_times-? WHERE id=?",
        (count, card_id),
    )
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    comm = 35.0 * count if tech_id else 0.0
    c.execute(
        """INSERT INTO orders (order_no, order_type, member_id, member_name, room_id, room_name,
           tech_id, tech_name, commission, total_amount, paid_amount, payment_method, items_summary, status, created_at)
           VALUES (?, '计次消费', ?, ?, ?, ?, ?, ?, ?, 0, 0, '计次卡扣除', ?, '已完成', ?)""",
        (gen_order_no(), tc["member_id"], m["name"], room_id, room_name, tech_id, tech_name,
         comm, f"{tc['card_name']} 划扣 {count} 次 (余 {tc['remaining_times']-count} 次)", now_str),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": f"划卡成功，剩余 {tc['remaining_times']-count} 次"})


@app.route("/api/orders", methods=["GET"])
def api_orders():
    conn = get_db()
    limit = int(request.args.get("limit", 80))
    order_type = request.args.get("type", "").strip()
    sql = "SELECT * FROM orders"
    params = []
    if order_type:
        sql += " WHERE order_type=?"
        params.append(order_type)
    sql += " ORDER BY id DESC LIMIT ?"
    params.append(limit)
    rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    conn.close()
    return jsonify(rows)


@app.route("/api/orders/<int:order_id>/refund", methods=["POST"])
def api_order_refund(order_id):
    conn = get_db()
    c = conn.cursor()
    o = c.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone()
    if not o or o["status"] == "已撤单":
        conn.close()
        return jsonify({"error": "订单不存在或已撤单"}), 400

    c.execute("UPDATE orders SET status='已撤单' WHERE id=?", (order_id,))
    # 若为会员余额消费，退回余额；若为充值撤单，扣回余额
    if o["member_id"]:
        if o["payment_method"] == "会员余额" and o["order_type"] in ("商品消费", "快速消费", "计次购卡"):
            c.execute("UPDATE members SET balance=ROUND(balance+?, 2) WHERE id=?", (o["paid_amount"], o["member_id"]))
        elif o["order_type"] == "会员充值":
            c.execute("UPDATE members SET balance=MAX(0, ROUND(balance-?, 2)) WHERE id=?", (o["total_amount"], o["member_id"]))
    conn.commit()
    conn.close()
    return jsonify({"message": "撤单/退款已处理"})


# ==================== 商品与服务项目 API ====================
@app.route("/api/services", methods=["GET", "POST"])
def api_services():
    conn = get_db()
    c = conn.cursor()
    if request.method == "GET":
        rows = [dict(r) for r in c.execute("SELECT * FROM services WHERE status=1 ORDER BY category, id").fetchall()]
        conn.close()
        return jsonify(rows)

    data = request.json or {}
    name = data.get("name", "").strip()
    if not name:
        conn.close()
        return jsonify({"error": "项目/商品名称不能为空"}), 400

    c.execute(
        """INSERT INTO services (name, category, item_type, duration, price, member_price, commission, stock)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            name,
            data.get("category", "足疗养生"),
            data.get("item_type", "服务项目"),
            int(data.get("duration", 60) or 0),
            float(data.get("price", 0) or 0),
            float(data.get("member_price", 0) or 0),
            float(data.get("commission", 0) or 0),
            int(data.get("stock", 999) or 0),
        ),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "新增项目/商品成功"})


@app.route("/api/services/<int:sid>", methods=["DELETE"])
def api_service_delete(sid):
    conn = get_db()
    conn.execute("UPDATE services SET status=0 WHERE id=?", (sid,))
    conn.commit()
    conn.close()
    return jsonify({"message": "已下架"})


# ==================== 技师 & 包间房态 API ====================
@app.route("/api/technicians", methods=["GET", "POST"])
def api_technicians():
    conn = get_db()
    c = conn.cursor()
    if request.method == "GET":
        rows = [dict(r) for r in c.execute("SELECT * FROM technicians ORDER BY code").fetchall()]
        conn.close()
        return jsonify(rows)

    data = request.json or {}
    c.execute(
        "INSERT INTO technicians (code, name, gender, specialty, phone, status) VALUES (?, ?, ?, ?, ?, '空闲')",
        (data.get("code", ""), data.get("name", ""), data.get("gender", "女"), data.get("specialty", ""), data.get("phone", "")),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "新增技师成功"})


@app.route("/api/technicians/<int:tid>/status", methods=["POST"])
def api_tech_status(tid):
    status = (request.json or {}).get("status", "空闲")
    conn = get_db()
    conn.execute("UPDATE technicians SET status=? WHERE id=?", (status, tid))
    conn.commit()
    conn.close()
    return jsonify({"message": "状态已更新"})


@app.route("/api/rooms", methods=["GET", "POST"])
def api_rooms():
    conn = get_db()
    c = conn.cursor()
    if request.method == "GET":
        rows = [dict(r) for r in c.execute("SELECT * FROM rooms ORDER BY id").fetchall()]
        conn.close()
        return jsonify(rows)

    data = request.json or {}
    c.execute(
        "INSERT INTO rooms (name, room_type, status, current_order_info) VALUES (?, ?, '空闲', '')",
        (data.get("name", ""), data.get("room_type", "足浴雅间")),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "新增包间成功"})


@app.route("/api/rooms/<int:rid>/status", methods=["POST"])
def api_room_status(rid):
    data = request.json or {}
    conn = get_db()
    conn.execute(
        "UPDATE rooms SET status=?, current_order_info=? WHERE id=?",
        (data.get("status", "空闲"), data.get("current_order_info", ""), rid),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "房态已更新"})


# ==================== 支出管理 API ====================
@app.route("/api/expenses", methods=["GET", "POST"])
def api_expenses():
    conn = get_db()
    c = conn.cursor()
    if request.method == "GET":
        rows = [dict(r) for r in c.execute("SELECT * FROM expenses ORDER BY expense_date DESC, id DESC").fetchall()]
        total = sum(r["amount"] for r in rows)
        conn.close()
        return jsonify({"items": rows, "total": round(total, 2)})

    data = request.json or {}
    amount = float(data.get("amount", 0) or 0)
    if amount <= 0:
        conn.close()
        return jsonify({"error": "支出金额必须大于0"}), 400
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    c.execute(
        "INSERT INTO expenses (category, amount, operator, remark, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (
            data.get("category", "日常耗材"),
            amount,
            data.get("operator", "店长"),
            data.get("remark", ""),
            data.get("expense_date") or datetime.datetime.now().strftime("%Y-%m-%d"),
            now_str,
        ),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "支出登记成功"})


@app.route("/api/expenses/<int:eid>", methods=["DELETE"])
def api_expense_delete(eid):
    conn = get_db()
    conn.execute("DELETE FROM expenses WHERE id=?", (eid,))
    conn.commit()
    conn.close()
    return jsonify({"message": "已删除"})

@app.route("/api/expenses/analytics")
def api_expenses_analytics():
    conn = get_db()
    c = conn.cursor()
    now = datetime.datetime.now()
    month = (request.args.get("month") or now.strftime("%Y-%m")).strip()
    year = (request.args.get("year") or month[:4] or str(now.year)).strip()
    category = (request.args.get("category") or "全部").strip()

    # 1. 当月费用类支出合计汇总（按类目）
    cat_rows = c.execute(
        """SELECT category, COUNT(*) AS cnt, ROUND(COALESCE(SUM(amount), 0), 2) AS total
           FROM expenses
           WHERE expense_date LIKE ?
           GROUP BY category""",
        (month + "%",),
    ).fetchall()
    cat_map = {r["category"]: {"count": int(r["cnt"]), "amount": round(float(r["total"]), 2)} for r in cat_rows}

    month_expense_total = round(sum(v["amount"] for v in cat_map.values()), 2)

    all_cats = list(EXPENSE_CATEGORIES)
    for k in cat_map:
        if k not in all_cats:
            all_cats.append(k)

    monthly_summary = []
    for cat_name in all_cats:
        info = cat_map.get(cat_name, {"count": 0, "amount": 0.0})
        ratio = round((info["amount"] / month_expense_total) * 100, 1) if month_expense_total > 0 else 0.0
        monthly_summary.append({
            "category": cat_name,
            "count": info["count"],
            "amount": info["amount"],
            "ratio": ratio,
        })

    # 2. 当月销售收入与成本核算
    sales_revenue = round(float(c.execute(
        """SELECT COALESCE(SUM(paid_amount), 0) FROM orders
           WHERE status='已完成' AND order_type IN ('商品消费','快速消费','计次购卡') AND created_at LIKE ?""",
        (month + "%",),
    ).fetchone()[0]), 2)

    recharge_inflow = round(float(c.execute(
        """SELECT COALESCE(SUM(paid_amount), 0) FROM orders
           WHERE status='已完成' AND order_type='会员充值' AND created_at LIKE ?""",
        (month + "%",),
    ).fetchone()[0]), 2)

    cash_sales = round(float(c.execute(
        """SELECT COALESCE(SUM(paid_amount), 0) FROM orders
           WHERE status='已完成' AND order_type IN ('商品消费','快速消费','计次购卡')
             AND payment_method != '会员余额' AND created_at LIKE ?""",
        (month + "%",),
    ).fetchone()[0]), 2)

    tech_commission = round(float(c.execute(
        """SELECT COALESCE(SUM(commission), 0) FROM orders
           WHERE status='已完成' AND created_at LIKE ?""",
        (month + "%",),
    ).fetchone()[0]), 2)

    total_cash_inflow = round(recharge_inflow + cash_sales, 2)

    # 3. 选定费用类目的按月份统计（当年 1~12 月）
    monthly_curve = []
    for m_idx in range(1, 13):
        ym = f"{year}-{m_idx:02d}"
        if category == "全部":
            row = c.execute(
                "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date LIKE ?",
                (ym + "%",),
            ).fetchone()
        else:
            row = c.execute(
                "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total FROM expenses WHERE category=? AND expense_date LIKE ?",
                (category, ym + "%"),
            ).fetchone()
        monthly_curve.append({
            "month": ym,
            "label": f"{m_idx}月",
            "count": int(row["cnt"]),
            "amount": round(float(row["total"]), 2),
        })

    year_category_total = round(sum(item["amount"] for item in monthly_curve), 2)

    # 4. 当月支出明细列表
    month_items = [dict(r) for r in c.execute(
        "SELECT * FROM expenses WHERE expense_date LIKE ? ORDER BY expense_date DESC, id DESC",
        (month + "%",),
    ).fetchall()]

    conn.close()
    return jsonify({
        "month": month,
        "year": year,
        "category": category,
        "categories": all_cats,
        "monthly_summary": monthly_summary,
        "month_expense_total": month_expense_total,
        "cost_accounting": {
            "sales_revenue": sales_revenue,
            "recharge_inflow": recharge_inflow,
            "total_cash_inflow": total_cash_inflow,
            "expense_total": month_expense_total,
            "tech_commission": tech_commission,
        },
        "monthly_curve": monthly_curve,
        "year_category_total": year_category_total,
        "month_items": month_items,
    })



# ==================== 会员营销 API ====================
@app.route("/api/marketing", methods=["GET", "POST"])
def api_marketing():
    conn = get_db()
    c = conn.cursor()
    if request.method == "GET":
        campaigns = [dict(r) for r in c.execute("SELECT * FROM marketing_campaigns WHERE status=1 ORDER BY id DESC").fetchall()]
        # 沉睡会员（14天内无消费记录）
        cutoff = (datetime.datetime.now() - datetime.timedelta(days=14)).strftime("%Y-%m-%d")
        sleeping = [dict(r) for r in c.execute(
            """SELECT m.id, m.name, m.phone, m.balance, m.card_no,
                      COALESCE(MAX(o.created_at), m.created_at) AS last_visit
               FROM members m
               LEFT JOIN orders o ON m.id = o.member_id
               GROUP BY m.id
               HAVING last_visit < ?
               ORDER BY m.balance DESC""",
            (cutoff,),
        ).fetchall()]
        conn.close()
        return jsonify({"campaigns": campaigns, "sleeping_members": sleeping})

    data = request.json or {}
    c.execute(
        """INSERT INTO marketing_campaigns (title, campaign_type, rule_desc, recharge_threshold, bonus_amount, times_count, price)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            data.get("title", ""),
            data.get("campaign_type", "充值满赠"),
            data.get("rule_desc", ""),
            float(data.get("recharge_threshold", 0) or 0),
            float(data.get("bonus_amount", 0) or 0),
            int(data.get("times_count", 0) or 0),
            float(data.get("price", 0) or 0),
        ),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "营销活动已创建"})


# ==================== 报表与交班 API ====================
@app.route("/api/reports")
def api_reports():
    conn = get_db()
    c = conn.cursor()
    month_prefix = request.args.get("month") or datetime.datetime.now().strftime("%Y-%m")

    # 支付方式汇总
    pay_rows = [dict(r) for r in c.execute(
        """SELECT payment_method, COUNT(*) AS cnt, ROUND(SUM(paid_amount), 2) AS total
           FROM orders WHERE status='已完成' AND created_at LIKE ?
           GROUP BY payment_method""",
        (month_prefix + "%",),
    ).fetchall()]

    # 技师业绩与提成报表
    tech_rows = [dict(r) for r in c.execute(
        """SELECT tech_name, COUNT(*) AS clock_count,
                  ROUND(SUM(paid_amount), 2) AS revenue,
                  ROUND(SUM(commission), 2) AS total_commission
           FROM orders
           WHERE status='已完成' AND tech_name != '' AND created_at LIKE ?
           GROUP BY tech_name
           ORDER BY total_commission DESC""",
        (month_prefix + "%",),
    ).fetchall()]

    # 本月支出
    exp_total = c.execute(
        "SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE expense_date LIKE ?",
        (month_prefix + "%",),
    ).fetchone()[0]

    # 订单类型分布
    type_rows = [dict(r) for r in c.execute(
        """SELECT order_type, COUNT(*) AS cnt, ROUND(SUM(paid_amount), 2) AS total
           FROM orders WHERE status='已完成' AND created_at LIKE ?
           GROUP BY order_type""",
        (month_prefix + "%",),
    ).fetchall()]

    conn.close()
    return jsonify({
        "month": month_prefix,
        "payment_stats": pay_rows,
        "tech_stats": tech_rows,
        "type_stats": type_rows,
        "expense_total": round(float(exp_total), 2),
    })


@app.route("/api/shift", methods=["GET", "POST"])
def api_shift():
    conn = get_db()
    c = conn.cursor()
    today = datetime.datetime.now().strftime("%Y-%m-%d")

    def sum_pay(method):
        return round(float(c.execute(
            "SELECT COALESCE(SUM(paid_amount),0) FROM orders WHERE status='已完成' AND payment_method=? AND created_at LIKE ?",
            (method, today + "%"),
        ).fetchone()[0]), 2)

    preview = {
        "cash_total": sum_pay("现金"),
        "wechat_total": sum_pay("微信支付"),
        "alipay_total": sum_pay("支付宝"),
        "balance_deduct": sum_pay("会员余额"),
        "recharge_total": round(float(c.execute(
            "SELECT COALESCE(SUM(paid_amount),0) FROM orders WHERE status='已完成' AND order_type='会员充值' AND created_at LIKE ?",
            (today + "%",),
        ).fetchone()[0]), 2),
        "refund_total": round(float(c.execute(
            "SELECT COALESCE(SUM(paid_amount),0) FROM orders WHERE status='已撤单' AND created_at LIKE ?",
            (today + "%",),
        ).fetchone()[0]), 2),
        "order_count": c.execute(
            "SELECT COUNT(*) FROM orders WHERE created_at LIKE ?", (today + "%",)
        ).fetchone()[0],
    }

    if request.method == "GET":
        history = [dict(r) for r in c.execute("SELECT * FROM shifts ORDER BY id DESC LIMIT 15").fetchall()]
        conn.close()
        return jsonify({"preview": preview, "history": history})

    data = request.json or {}
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    c.execute(
        """INSERT INTO shifts (operator, start_time, end_time, cash_total, wechat_total, alipay_total,
           balance_deduct, recharge_total, refund_total, order_count, remark)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            data.get("operator", "前台值班"),
            today + " 09:00:00",
            now_str,
            preview["cash_total"],
            preview["wechat_total"],
            preview["alipay_total"],
            preview["balance_deduct"],
            preview["recharge_total"],
            preview["refund_total"],
            preview["order_count"],
            data.get("remark", ""),
        ),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "交班记录已保存"})


@app.route("/api/export/orders.csv")
def api_export_orders():
    conn = get_db()
    rows = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()
    conn.close()
    output = io.StringIO()
    output.write("\ufeff")  # UTF-8 BOM for Excel
    writer = csv.writer(output)
    writer.writerow(["订单号", "类型", "会员", "包间", "技师", "提成", "原价", "实付", "支付方式", "项目明细", "状态", "时间"])
    for r in rows:
        writer.writerow([
            r["order_no"], r["order_type"], r["member_name"], r["room_name"],
            r["tech_name"], r["commission"], r["total_amount"], r["paid_amount"],
            r["payment_method"], r["items_summary"], r["status"], r["created_at"],
        ])
    return Response(
        output.getvalue(),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=spa_orders_export.csv"},
    )


@app.route("/api/backup_db")
def api_backup_db():
    return send_file(DB_PATH, as_attachment=True, download_name="spa_pos_backup.db")


# ==================== 系统设置 & 会员等级 API ====================
@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    conn = get_db()
    c = conn.cursor()
    if request.method == "GET":
        settings = {r["key"]: r["value"] for r in c.execute("SELECT * FROM settings").fetchall()}
        levels = [dict(r) for r in c.execute("SELECT * FROM member_levels ORDER BY id").fetchall()]
        conn.close()
        return jsonify({"settings": settings, "levels": levels})

    data = request.json or {}
    for k, v in data.items():
        c.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (k, str(v)))
    conn.commit()
    conn.close()
    return jsonify({"message": "系统设置已保存"})


if __name__ == "__main__":
    init_db()
    print("悦享SPA · 会员收银管理系统已启动: http://127.0.0.1:5000")
    app.run(host="0.0.0.0", port=5000, debug=True)
