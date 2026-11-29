//+------------------------------------------------------------------+
//| 5ABI_Copier.mq5 - copies trades from one MT5 account to another   |
//|                                                                  |
//| One EA, two jobs (input Role):                                   |
//|   MASTER   - reads the trades on this account and shares them.   |
//|              It never opens, changes or closes a trade.          |
//|   FOLLOWER - copies the Master's trades onto this account, with  |
//|              its own lot size and its own prop firm guards.      |
//|                                                                  |
//| Both MT5 terminals must run on the SAME computer (or VPS). They   |
//| talk through MT5's shared "Common\Files" folder, ~0.1 s.         |
//| One MT5 terminal = one account at a time, so Master and Follower |
//| need two MT5 installs (e.g. FundedNext MT5 + FTMO MT5).          |
//| v1.20: glass card panel, Master sees every Follower and can      |
//| pause one, pause all or close all copies. Licence code COPIER:   |
//| the Master and every Follower account need a licence slot.       |
//| v1.30: KATANA link, profit target stop, day profit cap, filters  |
//| (sides, hours, spread, skip list, only with SL), phone alerts,   |
//| and Role "Phone link": put it on a 2nd chart of the Master MT5   |
//| to control everything from 5abifx.com. Website calls only run    |
//| on that chart, so copying never waits for the internet.          |
//+------------------------------------------------------------------+
#property copyright "5ABI.FX"
#property version   "1.30"
#property description "5ABI.FX Copier: Master shares trades, Follower copies them"
#property description "with its own lot size and daily / max loss guards."

#include <Trade\Trade.mqh>
#include <Canvas\Canvas.mqh>

#define EA_CODE        "COPIER"                // licence code in Admin > EAs
#define LICENSE_SERVER "https://5abifx.com"
#define LICENSE_SALT   6610457
#define LICENSE_TIMEOUT_MS 2500             // licence check waits at most 2.5 s, once an hour, never mid-copy
#include "LicenseCheck.mqh"

enum ENUM_ROLE     { ROLE_MASTER = 0,   // Master (send my trades)
                     ROLE_FOLLOWER = 1, // Follower (copy trades here)
                     ROLE_LINK = 2      // Phone link (2nd chart on the Master MT5)
                   };
enum ENUM_SIDES    { SIDES_BOTH = 0,    // Buys and sells
                     SIDES_BUY = 1,     // Buys only
                     SIDES_SELL = 2     // Sells only
                   };
enum ENUM_LOT_MODE { LOT_MATCH = 5,     // Same risk % as Master (recommended)
                     LOT_BALANCE = 0,   // Balance ratio (my balance / Master balance)
                     LOT_RISK = 1,      // Risk % per trade (needs Master SL)
                     LOT_MULTIPLY = 2,  // Master lots x multiplier
                     LOT_SAME = 3,      // Same lots as Master
                     LOT_FIXED = 4      // Fixed lot
                   };

input group "Main"
input ENUM_ROLE     Role            = ROLE_FOLLOWER; // Role
input string        Channel         = "MAIN";        // Channel (same name on Master and Follower)
input long          OnlyAccount     = 0;             // Only run on this account number (0 = any)
input string        LinkKey         = "";            // Phone link key (5abifx.com > Copier). Phone link role only

input group "Follower: lot size"
input ENUM_LOT_MODE LotMode         = LOT_MATCH;     // Lot mode
input double        LotMultiplier   = 1.0;           // Multiplier (all modes except Fixed; 0.5 = half the risk)
input double        RiskPercent     = 0.5;           // Risk % per trade (Risk mode)
input double        FixedLot        = 0.10;          // Fixed lot (Fixed mode)
input double        MaxLotPerTrade  = 5.0;           // Max lots per copied trade (0 = no cap)
input int           MaxOpenCopies   = 10;            // Max copied trades open at once

input group "Follower: what to copy"
input string        CopySymbols     = "";            // Only these symbols, e.g. XAUUSD,NAS100 (empty = all)
input string        SymbolMap       = "";            // Different names, e.g. US30=US30.cash,XAUUSD=GOLD
input bool          CopySLTP        = true;          // Copy stop loss and take profit (and their moves)
input bool          CopyPartials    = true;          // Copy partial closes
input bool          Reverse         = false;         // Reverse (open the opposite side)
input int           MaxTradeAgeSec  = 30;            // Skip Master trades older than this (seconds)
input int           MaxEntryGapPts  = 0;             // Skip if price moved more than N points (0 = off)
input int           SlippagePoints  = 30;            // Max slippage when opening / closing (points)
input long          MasterAccount   = 0;             // Master account number to accept (0 = first seen)
input ENUM_SIDES    CopySides       = SIDES_BOTH;    // Which Master trades to copy
input string        SkipSymbols     = "";            // Never copy these symbols, e.g. BTCUSD,US30
input bool          OnlyWithSL      = false;         // Only copy trades that have a stop loss
input int           CopyFromHour    = 0;             // Copy from this hour (broker time, 0-23)
input int           CopyToHour      = 24;            // Copy until this hour (broker time, 1-24)
input int           MaxSpreadPts    = 0;             // Wait while spread is above N points (0 = off)

input group "Follower: prop firm guards"
input double        RulesAccountSize = 100000;       // Account size the firm's rules use (0 = start balance)
input double        StopDailyLossPct = 4.0;          // Stop for the day at this daily loss % (0 = off)
input double        StopMaxLossPct   = 9.0;          // Stop for good at this total loss % (0 = off)
input bool          CloseOnStop      = true;         // Close copied trades when a guard stops copying
input double        TargetPct        = 0;            // Stop at this profit target % (0 = off), e.g. 10
input bool          CloseOnTarget    = true;         // Close copied trades when the target is reached
input double        DayProfitCapPct  = 0;            // Consistency: stop for the day at this profit % (0 = off)
input bool          CloseOnDayCap    = false;        // Close copied trades when the day cap is reached
input bool          FollowKatana     = true;         // Pause new copies while KATANA locks this account
input bool          CloseOnKatana    = false;        // Close copied trades when KATANA locks

input group "Alerts"
input bool          PushAlerts       = true;         // Push to the MT5 phone app (needs MetaQuotes ID in Options)
input bool          PopupAlerts      = false;        // Also show a pop-up on this PC

input group "Panel"
input bool          ShowPanel       = true;          // Show the panel on the chart
input int           TimerMs         = 100;           // Check every N milliseconds

#define CP_VER       "1.30"
#define CP_MAGIC     55102026
#define CP_DIR       "5ABI_Copier\\"
#define CP_TAG       "5C"
#define CP_STALE_SEC 5
#define PFX          "5ABICP_"

CTrade g_trade;

//--- Master side
string   g_lastSnapshot = "";
datetime g_lastWrite    = 0;
uint     g_startMs      = 0;
bool     g_masterPaused = false;
long     g_seq          = 0;

//--- Follower side: last good read of the Master file
struct MasterPos
  {
   ulong    ticket;
   string   symbol;
   int      type;      // 0 buy, 1 sell
   double   volume;
   double   price;
   double   sl;
   double   tp;
   datetime opened;    // Master server time
   double   risk;      // Master money lost if SL is hit (0 = no SL)
   double   val;       // Master money per 1.0 price move per lot
  };
MasterPos g_m[];
int      g_mCount     = 0;
long     g_mLogin     = 0;
datetime g_mGmt       = 0;
datetime g_mNow       = 0;
double   g_mBalance   = 0;
bool     g_mPaused    = false;
bool     g_mConnected = false;
string   g_status     = "Starting";
string   g_lastEvent  = "-";
int      g_copiedToday = 0;
long     g_dayKey      = 0;
double   g_dayStart    = 0;
bool     g_dailyStop   = false;
bool     g_maxStop     = false;
bool     g_userPaused  = false;
double   g_delaySum    = 0;
int      g_delayN      = 0;
datetime g_lastLog     = 0;
string   g_lastRisk    = "-";
bool     g_remotePaused = false;
bool     g_targetStop  = false;
bool     g_dayCapStop  = false;
bool     g_katanaLock  = false;
uint     g_activityMs  = 0;      // last copy action (the licence check waits for a quiet moment)
datetime g_offSince    = 0;      // Follower: when the Master went offline
string   g_wait        = "";     // Follower: why a young trade is waiting (spread, no SL)

//+------------------------------------------------------------------+
//| helpers                                                          |
//+------------------------------------------------------------------+
string FileName()   { return CP_DIR + Channel + ".txt"; }
string Login()      { return IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)); }
string GvPrefix()   { return "5C_" + Channel + "_" + Login() + "_"; }

bool AccountAllowed()
  {
   return OnlyAccount == 0 || AccountInfoInteger(ACCOUNT_LOGIN) == OnlyAccount;
  }

void Log(const string s)
  {
   g_lastEvent = s;
   g_activityMs = GetTickCount();
   Print("5ABI Copier: ", s);
  }

string Money(const double v)
  {
   return (v < 0 ? "-$" : "$") + DoubleToString(MathAbs(v), 0);
  }

string Trim(string s)
  {
   StringTrimLeft(s);
   StringTrimRight(s);
   return s;
  }

//+------------------------------------------------------------------+
//| alerts: phone push / pop-up, each kind at most once a minute     |
//| (MT5 allows ~10 pushes a minute; SendNotification never waits)   |
//+------------------------------------------------------------------+
string   g_ntKey[];
datetime g_ntAt[];
void Notify(const string key, const string text, const int everySec = 60)
  {
   if(!PushAlerts && !PopupAlerts) return;
   int n = ArraySize(g_ntKey), k = -1;
   for(int i = 0; i < n; i++) if(g_ntKey[i] == key) { k = i; break; }
   if(k >= 0 && TimeLocal() - g_ntAt[k] < everySec) return;
   if(k < 0)
     {
      if(n >= 40) { ArrayRemove(g_ntKey, 0, 1); ArrayRemove(g_ntAt, 0, 1); n--; }
      ArrayResize(g_ntKey, n + 1); ArrayResize(g_ntAt, n + 1);
      k = n; g_ntKey[k] = key;
     }
   g_ntAt[k] = TimeLocal();
   string msg = "Copier " + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN) % 100, 2, '0') + ": " + text;
   if(PushAlerts && TerminalInfoInteger(TERMINAL_NOTIFICATIONS_ENABLED)) SendNotification(msg);
   if(PopupAlerts) Alert(msg);
  }

bool InList(const string list, const string sym)
  {
   if(Trim(list) == "") return false;
   string p[];
   int n = StringSplit(list, ',', p);
   for(int i = 0; i < n; i++)
      if(Trim(p[i]) == sym) return true;
   return false;
  }

bool SideWanted(const int masterType)
  {
   return CopySides == SIDES_BOTH || (CopySides == SIDES_BUY && masterType == 0) || (CopySides == SIDES_SELL && masterType == 1);
  }

bool HourWanted()
  {
   if(CopyFromHour <= 0 && CopyToHour >= 24) return true;
   MqlDateTime t;
   TimeToStruct(TimeCurrent(), t);
   if(CopyFromHour <= CopyToHour) return t.hour >= CopyFromHour && t.hour < CopyToHour;
   return t.hour >= CopyFromHour || t.hour < CopyToHour;     // e.g. 22 -> 6 over midnight
  }

// KATANA keeps its lock time in a terminal global variable: RM_SH_<login>_LOCK
bool KatanaLocked()
  {
   if(!FollowKatana) return false;
   string n = "RM_SH_" + Login() + "_LOCK";
   return GlobalVariableCheck(n) && TimeCurrent() < (datetime)GlobalVariableGet(n);
  }

//+------------------------------------------------------------------+
//| MASTER: write a snapshot of open positions                       |
//+------------------------------------------------------------------+
void MasterTick()
  {
   bool connected = (bool)TerminalInfoInteger(TERMINAL_CONNECTED);
   // give MT5 a few seconds after start to load the positions list
   if(GetTickCount() - g_startMs < 4000)
     {
      g_status = "Loading trades";
      return;
     }

   string body = "";
   int n = 0;
   for(int i = 0; i < PositionsTotal(); i++)
     {
      ulong t = PositionGetTicket(i);
      if(t == 0) continue;
      long type = PositionGetInteger(POSITION_TYPE);
      string psym = PositionGetString(POSITION_SYMBOL);
      double popen = PositionGetDouble(POSITION_PRICE_OPEN), psl = PositionGetDouble(POSITION_SL);
      double pvol = PositionGetDouble(POSITION_VOLUME);
      ENUM_ORDER_TYPE pot = (type == POSITION_TYPE_BUY) ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
      double risk = 0, val = 0;
      if(psl > 0 && OrderCalcProfit(pot, psym, pvol, popen, psl, risk)) risk = (risk < 0) ? -risk : 0;
      else risk = 0;
      if(!OrderCalcProfit(ORDER_TYPE_BUY, psym, 1.0, popen, popen + 1.0, val)) val = 0;
      body += StringFormat("P;%I64u;%s;%d;%.2f;%.10g;%.10g;%.10g;%I64d;%.2f;%.6f\n",
                           t,
                           PositionGetString(POSITION_SYMBOL),
                           (int)type,
                           PositionGetDouble(POSITION_VOLUME),
                           PositionGetDouble(POSITION_PRICE_OPEN),
                           PositionGetDouble(POSITION_SL),
                           PositionGetDouble(POSITION_TP),
                           (long)PositionGetInteger(POSITION_TIME),
                           risk, val);
      n++;
     }

   string state = body + (g_masterPaused ? "1" : "0") + (connected ? "1" : "0");
   datetime now = TimeGMT();
   // write when something changed, plus a heartbeat every second
   if(state == g_lastSnapshot && now == g_lastWrite) return;
   if(state != g_lastSnapshot) g_activityMs = GetTickCount();

   g_seq++;
   string head = StringFormat("H;%s;%I64d;%I64d;%I64d;%I64d;%.2f;%.2f;%d;%d;%d\n",
                              CP_VER,
                              AccountInfoInteger(ACCOUNT_LOGIN),
                              g_seq,
                              (long)now,
                              (long)TimeCurrent(),
                              AccountInfoDouble(ACCOUNT_BALANCE),
                              AccountInfoDouble(ACCOUNT_EQUITY),
                              g_masterPaused ? 1 : 0,
                              connected ? 1 : 0,
                              n);
   string all = head + body + "E;" + IntegerToString(n) + "\n";

   int h = FileOpen(FileName(), FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ);
   if(h == INVALID_HANDLE)
     {
      g_status = "Cannot write file";
      return;
     }
   FileWriteString(h, all);
   FileClose(h);

   g_lastSnapshot = state;
   g_lastWrite = now;
   g_mCount = n;
   g_status = !connected ? "Broker offline" : (g_masterPaused ? "Paused" : "Sending");
  }

//+------------------------------------------------------------------+
//| FOLLOWER: read the Master file (only accepts a complete file)    |
//+------------------------------------------------------------------+
bool ReadMaster()
  {
   int h = FileOpen(FileName(), FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ | FILE_SHARE_WRITE);
   if(h == INVALID_HANDLE) return false;

   MasterPos tmp[];
   int count = 0, want = -1, endCount = -1;
   long login = 0;
   datetime gmt = 0, mnow = 0;
   double bal = 0;
   bool paused = false, conn = false;

   while(!FileIsEnding(h))
     {
      string line = FileReadString(h);
      if(line == "") continue;
      string f[];
      int k = StringSplit(line, ';', f);
      if(k < 2) continue;
      if(f[0] == "H" && k >= 11)
        {
         login  = StringToInteger(f[2]);
         gmt    = (datetime)StringToInteger(f[4]);
         mnow   = (datetime)StringToInteger(f[5]);
         bal    = StringToDouble(f[6]);
         paused = f[8] == "1";
         conn   = f[9] == "1";
         want   = (int)StringToInteger(f[10]);
        }
      else if(f[0] == "P" && k >= 9)
        {
         ArrayResize(tmp, count + 1);
         tmp[count].ticket = (ulong)StringToInteger(f[1]);
         tmp[count].symbol = f[2];
         tmp[count].type   = (int)StringToInteger(f[3]);
         tmp[count].volume = StringToDouble(f[4]);
         tmp[count].price  = StringToDouble(f[5]);
         tmp[count].sl     = StringToDouble(f[6]);
         tmp[count].tp     = StringToDouble(f[7]);
         tmp[count].opened = (datetime)StringToInteger(f[8]);
         tmp[count].risk   = (k >= 11) ? StringToDouble(f[9]) : 0;
         tmp[count].val    = (k >= 11) ? StringToDouble(f[10]) : 0;
         count++;
        }
      else if(f[0] == "E")
         endCount = (int)StringToInteger(f[1]);
     }
   FileClose(h);

   // half-written file: ignore it and keep the last good one
   if(want < 0 || endCount != want || count != want || login == 0) return false;

   ArrayResize(g_m, count);
   for(int i = 0; i < count; i++) g_m[i] = tmp[i];
   g_mCount     = count;
   g_mLogin     = login;
   g_mGmt       = gmt;
   g_mNow       = mnow;
   g_mBalance   = bal;
   g_mPaused    = paused;
   g_mConnected = conn;
   return true;
  }

//+------------------------------------------------------------------+
//| symbols                                                          |
//+------------------------------------------------------------------+
bool SymbolWanted(const string masterSym)
  {
   if(InList(SkipSymbols, masterSym)) return false;
   if(Trim(CopySymbols) == "") return true;
   string list[];
   int n = StringSplit(CopySymbols, ',', list);
   for(int i = 0; i < n; i++)
      if(Trim(list[i]) == masterSym) return true;
   return false;
  }

string MapSymbol(const string masterSym)
  {
   // 1) user's map
   if(Trim(SymbolMap) != "")
     {
      string pairs[];
      int n = StringSplit(SymbolMap, ',', pairs);
      for(int i = 0; i < n; i++)
        {
         string kv[];
         if(StringSplit(pairs[i], '=', kv) == 2 && Trim(kv[0]) == masterSym)
            return Trim(kv[1]);
        }
     }
   // 2) same name
   bool custom = false;
   if(SymbolExist(masterSym, custom)) return masterSym;
   // 3) same name with a suffix, e.g. XAUUSD -> XAUUSD.r
   int total = SymbolsTotal(false);
   for(int i = 0; i < total; i++)
     {
      string s = SymbolName(i, false);
      if(StringFind(s, masterSym) == 0) return s;
     }
   return "";
  }

//+------------------------------------------------------------------+
//| lots                                                             |
//+------------------------------------------------------------------+
double NormalizeLots(const string sym, double lots)
  {
   double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   double mn   = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double mx   = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   if(step <= 0) step = 0.01;
   if(MaxLotPerTrade > 0 && lots > MaxLotPerTrade) lots = MaxLotPerTrade;
   lots = MathFloor(lots / step + 1e-9) * step;
   if(lots < mn) return 0;
   if(lots > mx) lots = mx;
   return NormalizeDouble(lots, 2);
  }

// money lost on this account if 1 lot hits the stop
double LossPerLot(const string sym, const int type, const double entry, const double sl)
  {
   if(sl <= 0) return 0;
   double profit = 0;
   ENUM_ORDER_TYPE ot = (type == 0) ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   if(!OrderCalcProfit(ot, sym, 1.0, entry, sl, profit)) return 0;
   return MathAbs(profit);
  }

// lots that give the same $ size as the Master, scaled by balance.
// Corrects for brokers whose contract size differs (e.g. gold 100 oz vs 10 oz).
double BalanceLots(const MasterPos &m, const string sym, const double entry)
  {
   if(g_mBalance <= 0) return 0;
   double lots = m.volume * AccountInfoDouble(ACCOUNT_BALANCE) / g_mBalance;
   double mine = 0;
   if(m.val > 0 && OrderCalcProfit(ORDER_TYPE_BUY, sym, 1.0, entry, entry + 1.0, mine) && mine > 0)
      lots *= m.val / mine;
   return lots;
  }

double CalcLots(const MasterPos &m, const string sym, const int type, const double entry)
  {
   double bal = AccountInfoDouble(ACCOUNT_BALANCE);
   double lots = 0;
   switch(LotMode)
     {
      case LOT_SAME:     lots = m.volume; break;
      case LOT_MULTIPLY: lots = m.volume * LotMultiplier; break;
      case LOT_FIXED:    lots = FixedLot; break;
      case LOT_RISK:
        {
         double lpl = LossPerLot(sym, type, entry, m.sl);
         lots = (lpl > 0) ? bal * RiskPercent / 100.0 / lpl
                          : BalanceLots(m, sym, entry) * LotMultiplier;   // no SL on Master
         break;
        }
      case LOT_MATCH:
        {
         // same % of balance at risk as the Master trade, measured to the same SL price
         double lpl = Reverse ? 0 : LossPerLot(sym, type, entry, m.sl);
         if(m.risk > 0 && g_mBalance > 0 && lpl > 0)
            lots = bal * (m.risk / g_mBalance) / lpl * LotMultiplier;
         else
            lots = BalanceLots(m, sym, entry) * LotMultiplier;           // no SL yet
         break;
        }
      default:
         lots = BalanceLots(m, sym, entry) * LotMultiplier;
     }
   return NormalizeLots(sym, lots);
  }


//+------------------------------------------------------------------+
//| copy tags: comment "5C|<master ticket>|<master lots>|<my lots>"  |
//+------------------------------------------------------------------+
bool ParseTag(const string comment, ulong &mt, double &mvol, double &fvol)
  {
   string p[];
   if(StringSplit(comment, '|', p) < 4 || p[0] != CP_TAG) return false;
   mt   = (ulong)StringToInteger(p[1]);
   mvol = StringToDouble(p[2]);
   fvol = StringToDouble(p[3]);
   return mt > 0;
  }

// a Master trade we already handled (copied, skipped or closed here) is never reopened
string DoneName(const ulong mt) { return GvPrefix() + IntegerToString((long)mt); }
bool   IsDone(const ulong mt)   { return GlobalVariableCheck(DoneName(mt)); }
void   MarkDone(const ulong mt) { GlobalVariableSet(DoneName(mt), (double)TimeCurrent()); }

void CleanOldDone()
  {
   string pre = GvPrefix();
   for(int i = GlobalVariablesTotal() - 1; i >= 0; i--)
     {
      string n = GlobalVariableName(i);
      if(StringFind(n, pre) != 0) continue;
      if(TimeCurrent() - GlobalVariableTime(n) > 14 * 86400) GlobalVariableDel(n);
     }
  }

int FindMaster(const ulong mt)
  {
   for(int i = 0; i < g_mCount; i++)
      if(g_m[i].ticket == mt) return i;
   return -1;
  }

//+------------------------------------------------------------------+
//| prop firm guards                                                 |
//+------------------------------------------------------------------+
double RulesBase()
  {
   if(RulesAccountSize > 0) return RulesAccountSize;
   string n = "5C_BASE_" + Login();
   if(!GlobalVariableCheck(n)) GlobalVariableSet(n, AccountInfoDouble(ACCOUNT_BALANCE));
   return GlobalVariableGet(n);
  }

void UpdateDay()
  {
   long key = (long)(TimeCurrent() / 86400);
   string nk = "5C_DK_" + Login(), ns = "5C_DS_" + Login();
   if(GlobalVariableCheck(nk) && (long)GlobalVariableGet(nk) == key && GlobalVariableCheck(ns))
     {
      g_dayKey = key;
      g_dayStart = GlobalVariableGet(ns);
      return;
     }
   g_dayKey = key;
   g_dayStart = MathMax(AccountInfoDouble(ACCOUNT_BALANCE), AccountInfoDouble(ACCOUNT_EQUITY));
   GlobalVariableSet(nk, (double)key);
   GlobalVariableSet(ns, g_dayStart);
   g_dailyStop = false;
   g_dayCapStop = false;
   g_copiedToday = 0;
  }

double DailyFloor() { return StopDailyLossPct > 0 ? g_dayStart - RulesBase() * StopDailyLossPct / 100.0 : -DBL_MAX; }
double MaxFloor()   { return StopMaxLossPct   > 0 ? RulesBase() * (1.0 - StopMaxLossPct / 100.0)   : -DBL_MAX; }
double GuardFloor() { return MathMax(DailyFloor(), MaxFloor()); }
double TargetLevel() { return TargetPct > 0 ? RulesBase() * (1.0 + TargetPct / 100.0) : DBL_MAX; }
double DayCapMoney() { return RulesBase() * DayProfitCapPct / 100.0; }

void CloseAllCopies(const string why)
  {
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i);
      if(t == 0 || PositionGetInteger(POSITION_MAGIC) != CP_MAGIC) continue;
      ulong mt; double mv, fv;
      if(!ParseTag(PositionGetString(POSITION_COMMENT), mt, mv, fv)) continue;
      if(g_trade.PositionClose(t)) MarkDone(mt);
     }
   Log("Closed copies: " + why);
  }

void CheckGuards()
  {
   UpdateDay();
   double eq = AccountInfoDouble(ACCOUNT_EQUITY);
   if(!g_maxStop && StopMaxLossPct > 0 && eq <= MaxFloor())
     {
      g_maxStop = true;
      Log("Max loss guard hit. Copying stopped.");
      if(CloseOnStop) CloseAllCopies("max loss guard");
     }
   if(!g_dailyStop && StopDailyLossPct > 0 && eq <= DailyFloor())
     {
      g_dailyStop = true;
      Log("Daily loss guard hit. Stopped until tomorrow.");
      if(CloseOnStop) CloseAllCopies("daily loss guard");
     }
   if(g_maxStop)   Notify("max", "max loss guard hit, copying stopped", 3600);
   if(g_dailyStop) Notify("daily", "daily loss guard hit, stopped for today", 3600);

   double bal = AccountInfoDouble(ACCOUNT_BALANCE);
   if(!g_targetStop && TargetPct > 0 && MathMax(eq, bal) >= TargetLevel())
     {
      g_targetStop = true;
      Log("Profit target reached. Copying stopped.");
      Notify("target", "profit target reached, copying stopped", 3600);
      if(CloseOnTarget) CloseAllCopies("profit target");
     }
   if(!g_dayCapStop && DayProfitCapPct > 0 && eq - g_dayStart >= DayCapMoney())
     {
      g_dayCapStop = true;
      Log("Day profit cap reached. Stopped until tomorrow.");
      Notify("daycap", "day profit cap reached, stopped for today", 3600);
      if(CloseOnDayCap) CloseAllCopies("day profit cap");
     }
   bool kl = KatanaLocked();
   if(kl && !g_katanaLock)
     {
      Log("KATANA locked this account: no new copies");
      Notify("katana", "KATANA locked the account, copies paused", 600);
      if(CloseOnKatana) CloseAllCopies("KATANA lock");
     }
   else if(!kl && g_katanaLock) Log("KATANA unlocked: copying again");
   g_katanaLock = kl;
  }

//+------------------------------------------------------------------+
//| FOLLOWER main loop                                               |
//+------------------------------------------------------------------+
void FollowerTick()
  {
   CheckGuards();

   if(!ReadMaster())
     {
      if(g_mGmt == 0) g_status = "Waiting for Master";
      return;
     }

   // lock onto one Master account so switching logins on the Master can't mix trades
   string lockName = "5C_ML_" + Channel + "_" + Login();
   long expect = MasterAccount;
   if(expect == 0)
     {
      if(!GlobalVariableCheck(lockName)) GlobalVariableSet(lockName, (double)g_mLogin);
      expect = (long)GlobalVariableGet(lockName);
     }
   if(g_mLogin != expect)
     {
      g_status = "Wrong Master account";
      return;
     }
   if(TimeGMT() - g_mGmt > CP_STALE_SEC || !g_mConnected)
     {
      g_status = "Master offline";
      if(g_offSince == 0) g_offSince = TimeLocal();
      if(TimeLocal() - g_offSince >= 30) Notify("offline", "Master offline, copies held as they are", 900);
      return;   // hold everything as it is; never close on old data
     }
   g_offSince = 0;

   bool canOpen = !g_userPaused && !g_remotePaused && !g_mPaused && !g_dailyStop && !g_maxStop &&
                  !g_targetStop && !g_dayCapStop && !g_katanaLock && LicenseIsValid();
   g_status = g_maxStop ? "Stopped: max loss" :
              g_dailyStop ? "Stopped for today" :
              g_targetStop ? "Target reached" :
              g_dayCapStop ? "Day cap reached" :
              !LicenseIsValid() ? "Not licensed" :
              g_katanaLock ? "KATANA locked" :
              g_userPaused ? "Paused" :
              g_remotePaused ? "Paused by Master" :
              g_mPaused ? "Master paused" : "Copying";

   // 1) manage copies that are already open
   int openCopies = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i);
      if(t == 0 || PositionGetInteger(POSITION_MAGIC) != CP_MAGIC) continue;
      ulong mt; double mvol, fvol;
      if(!ParseTag(PositionGetString(POSITION_COMMENT), mt, mvol, fvol)) continue;
      openCopies++;
      if(!IsDone(mt)) MarkDone(mt);

      int k = FindMaster(mt);
      string sym = PositionGetString(POSITION_SYMBOL);
      if(k < 0)
        {
         // Master closed it -> close here
         if(g_trade.PositionClose(t)) { Log("Closed copy of #" + IntegerToString((long)mt)); openCopies--; }
         continue;
        }

      // partial close on the Master
      double cur = PositionGetDouble(POSITION_VOLUME);
      if(CopyPartials && mvol > 0 && g_m[k].volume < mvol - 1e-8)
        {
         double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
         if(step <= 0) step = 0.01;
         double want = MathFloor(fvol * g_m[k].volume / mvol / step + 0.5) * step;
         double cut = NormalizeDouble(cur - want, 2);
         if(want < SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN))
           {
            if(g_trade.PositionClose(t)) Log("Closed copy (partial to zero) #" + IntegerToString((long)mt));
            continue;
           }
         if(cut >= step - 1e-8)
           {
            if(g_trade.PositionClosePartial(t, cut))
               Log("Partial " + DoubleToString(cut, 2) + " lots " + sym);
            continue;
           }
        }

      // stop loss / take profit moves
      if(CopySLTP && !Reverse)
        {
         double pt = SymbolInfoDouble(sym, SYMBOL_POINT);
         int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
         double sl = NormalizeDouble(g_m[k].sl, dg), tp = NormalizeDouble(g_m[k].tp, dg);
         if(MathAbs(PositionGetDouble(POSITION_SL) - sl) > pt / 2 ||
            MathAbs(PositionGetDouble(POSITION_TP) - tp) > pt / 2)
           {
            static datetime lastTry = 0;
            if(TimeCurrent() != lastTry)
              {
               lastTry = TimeCurrent();
               if(g_trade.PositionModify(t, sl, tp))
                  Log("SL/TP moved " + sym);
              }
           }
        }
     }

   // 2) open new Master trades
   g_wait = "";
   for(int i = 0; i < g_mCount; i++)
     {
      MasterPos m = g_m[i];
      if(IsDone(m.ticket)) continue;
      if(!SymbolWanted(m.symbol)) { MarkDone(m.ticket); continue; }
      if(!SideWanted(m.type))
        {
         MarkDone(m.ticket);
         Log("Skipped " + (m.type == 0 ? "buy" : "sell") + " " + m.symbol + " (side filter)");
         continue;
        }
      if(!HourWanted())
        {
         MarkDone(m.ticket);
         Log("Skipped " + m.symbol + ": outside copy hours");
         continue;
        }
      if(g_mNow - m.opened > MaxTradeAgeSec)
        {
         MarkDone(m.ticket);
         Log("Skipped old trade #" + IntegerToString((long)m.ticket));
         if(canOpen) Notify("miss" + IntegerToString((long)m.ticket), "missed " + m.symbol + " (too old to copy)", 3600);
         continue;
        }
      if(!canOpen) continue;   // still young: copy it if we resume in time
      if(OnlyWithSL && m.sl <= 0) { g_wait = "Waiting for SL"; continue; }   // the age rule skips it if none comes
      if(openCopies >= MaxOpenCopies) { g_status = "Max copies open"; continue; }

      string sym = MapSymbol(m.symbol);
      if(sym == "")
        {
         MarkDone(m.ticket);
         Log("No symbol for " + m.symbol + " (use Symbol map)");
         continue;
        }
      SymbolSelect(sym, true);

      int type = Reverse ? 1 - m.type : m.type;
      double entry = (type == 0) ? SymbolInfoDouble(sym, SYMBOL_ASK) : SymbolInfoDouble(sym, SYMBOL_BID);
      if(entry <= 0) continue;   // no price yet

      double pt = SymbolInfoDouble(sym, SYMBOL_POINT);
      if(MaxSpreadPts > 0 && SymbolInfoInteger(sym, SYMBOL_SPREAD) > MaxSpreadPts)
        {
         g_wait = "Spread too wide";   // try again next check while the trade is young
         continue;
        }
      if(MaxEntryGapPts > 0 && pt > 0 && MathAbs(entry - m.price) / pt > MaxEntryGapPts)
        {
         MarkDone(m.ticket);
         Log("Skipped: price moved too far " + sym);
         continue;
        }

      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double sl = 0, tp = 0;
      if(CopySLTP)
        {
         if(Reverse) { sl = m.tp; tp = m.sl; }
         else        { sl = m.sl; tp = m.tp; }
         sl = NormalizeDouble(sl, dg);
         tp = NormalizeDouble(tp, dg);
        }

      double lots = CalcLots(m, sym, type, entry);
      if(lots <= 0)
        {
         MarkDone(m.ticket);
         Log("Lot size too small for " + sym);
         continue;
        }

      // never open a trade whose stop loss would break the guard
      if(sl > 0)
        {
         double risk = LossPerLot(sym, type, entry, sl) * lots;
         if(AccountInfoDouble(ACCOUNT_EQUITY) - risk < GuardFloor())
           {
            MarkDone(m.ticket);
            Log("Skipped: SL would break loss limit");
            continue;
           }
        }

      string tag = StringFormat("%s|%I64u|%.2f|%.2f", CP_TAG, m.ticket, m.volume, lots);
      g_trade.SetTypeFillingBySymbol(sym);
      bool ok = (type == 0) ? g_trade.Buy(lots, sym, 0, sl, tp, tag)
                            : g_trade.Sell(lots, sym, 0, sl, tp, tag);
      if(!ok && (sl > 0 || tp > 0) && g_trade.ResultRetcode() == TRADE_RETCODE_INVALID_STOPS)
         ok = (type == 0) ? g_trade.Buy(lots, sym, 0, 0, 0, tag)
                          : g_trade.Sell(lots, sym, 0, 0, 0, tag);   // SL/TP added on next check
      if(ok)
        {
         MarkDone(m.ticket);
         openCopies++;
         g_copiedToday++;
         double myRisk = (sl > 0) ? LossPerLot(sym, type, entry, sl) * lots / AccountInfoDouble(ACCOUNT_BALANCE) * 100.0 : 0;
         double mRisk  = (m.risk > 0 && g_mBalance > 0) ? m.risk / g_mBalance * 100.0 : 0;
         g_lastRisk = (sl > 0 ? DoubleToString(myRisk, 2) + "%" : "no SL") +
                      " (M " + (mRisk > 0 ? DoubleToString(mRisk, 2) + "%" : "no SL") + ")";
         double delay = (double)(TimeGMT() - g_mGmt) + (double)(g_mNow - m.opened);
         g_delaySum += MathMax(0.0, delay);
         g_delayN++;
         Log(StringFormat("Copied %s %s %.2f", type == 0 ? "BUY" : "SELL", sym, lots));
        }
      else
        {
         // try again on the next check while the trade is young; then the age rule skips it
         if(TimeCurrent() != g_lastLog)
           {
            g_lastLog = TimeCurrent();
            Log("Open failed " + sym + ": " + g_trade.ResultRetcodeDescription());
            Notify("fail" + IntegerToString((long)m.ticket), "could not copy " + sym + ": " + g_trade.ResultRetcodeDescription(), 3600);
           }
        }
     }
  }

//+------------------------------------------------------------------+
//| Follower -> Master status, Master -> Follower control            |
//| (all through Common\Files on the same computer)                  |
//+------------------------------------------------------------------+
string StatusFile(const long login) { return CP_DIR + Channel + "_F_" + IntegerToString(login) + ".txt"; }
string CtlFile()                    { return CP_DIR + Channel + "_ctl.txt"; }

string ShortCompany()
  {
   string c = AccountInfoString(ACCOUNT_COMPANY);
   int sp = StringFind(c, " ");
   if(sp > 0) c = StringSubstr(c, 0, sp);
   if(StringLen(c) > 12) c = StringSubstr(c, 0, 12);
   return c == "" ? "Account" : c;
  }

string Mask(const long login)
  {
   string s = IntegerToString(login);
   return "••" + (StringLen(s) > 2 ? StringSubstr(s, StringLen(s) - 2) : s);
  }

// 0 = good (teal), 1 = paused (amber), 2 = stopped / offline (red)
int StatusCode(const string s)
  {
   if(s == "Copying" || s == "Sending") return 0;
   if(StringFind(s, "Stopped") == 0 || StringFind(s, "offline") >= 0 || StringFind(s, "Wrong") == 0 ||
      StringFind(s, "Not licensed") == 0) return 2;
   return 1;
  }

void CopiesPL(int &n, double &pl)
  {
   n = 0; pl = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i);
      if(t == 0 || PositionGetInteger(POSITION_MAGIC) != CP_MAGIC) continue;
      n++;
      pl += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
     }
  }

// Follower: tell the Master how it is doing (once a second)
void WriteFollowerStatus()
  {
   static datetime last = 0;
   if(TimeGMT() == last) return;
   last = TimeGMT();
   int n; double pl;
   CopiesPL(n, pl);
   double eq = AccountInfoDouble(ACCOUNT_EQUITY);
   string line = StringFormat("S;%I64d;%s;%s;%d;%s;%.0f;%.0f;%d;%.2f;%I64d;%.2f;%.2f;%.0f;%.2f;%.2f;%s;%.2f;%.2f\n",
                              AccountInfoInteger(ACCOUNT_LOGIN), ShortCompany(), g_status, g_copiedToday,
                              g_lastRisk,
                              StopDailyLossPct > 0 ? eq - DailyFloor() : -1,
                              StopMaxLossPct > 0 ? eq - MaxFloor() : -1,
                              n, pl, (long)TimeGMT(),
                              AccountInfoDouble(ACCOUNT_BALANCE), eq, RulesBase(), TargetPct, eq - g_dayStart,
                              AccountInfoString(ACCOUNT_CURRENCY), StopDailyLossPct, StopMaxLossPct);
   int h = FileOpen(StatusFile(AccountInfoInteger(ACCOUNT_LOGIN)), FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ);
   if(h == INVALID_HANDLE) return;
   FileWriteString(h, line + "E\n");
   FileClose(h);
  }

//--- Master: what it knows about each Follower
struct FInfo
  {
   long     login;
   string   name;
   string   status;
   int      copies;
   string   risk;
   double   daily;
   double   total;
   int      open;
   double   pl;
   datetime gmt;
  };
FInfo  g_f[];
int    g_fCount = 0;
long   g_fPaused[];          // Followers the Master paused one by one
long   g_closeSeq = 0;       // last "close all copies" command
long   g_closeTarget = 0;    // 0 = every Follower

bool FollowerPausedByMaster(const long login)
  {
   for(int i = 0; i < ArraySize(g_fPaused); i++)
      if(g_fPaused[i] == login) return true;
   return false;
  }

void ToggleFollowerPause(const long login)
  {
   int n = ArraySize(g_fPaused);
   for(int i = 0; i < n; i++)
      if(g_fPaused[i] == login)
        {
         g_fPaused[i] = g_fPaused[n - 1];
         ArrayResize(g_fPaused, n - 1);
         GlobalVariableDel("5C_FP_" + Channel + "_" + IntegerToString(login));
         Log("Resumed " + Mask(login));
         return;
        }
   ArrayResize(g_fPaused, n + 1);
   g_fPaused[n] = login;
   GlobalVariableSet("5C_FP_" + Channel + "_" + IntegerToString(login), 1);
   Log("Paused " + Mask(login));
  }

void LoadMasterControls()
  {
   string mp = "5C_MP_" + Channel;
   g_masterPaused = GlobalVariableCheck(mp) && GlobalVariableGet(mp) > 0;
   string pre = "5C_FP_" + Channel + "_";
   ArrayResize(g_fPaused, 0);
   for(int i = 0; i < GlobalVariablesTotal(); i++)
     {
      string n = GlobalVariableName(i);
      if(StringFind(n, pre) != 0) continue;
      int k = ArraySize(g_fPaused);
      ArrayResize(g_fPaused, k + 1);
      g_fPaused[k] = StringToInteger(StringSubstr(n, StringLen(pre)));
     }
  }

void SetMasterPaused(const bool p)
  {
   g_masterPaused = p;
   GlobalVariableSet("5C_MP_" + Channel, p ? 1 : 0);
  }

void WriteControl()
  {
   string body = StringFormat("X;%I64d;%I64d\n", g_closeSeq, g_closeTarget);
   for(int i = 0; i < ArraySize(g_fPaused); i++)
      body += "P;" + IntegerToString(g_fPaused[i]) + "\n";
   int h = FileOpen(CtlFile(), FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ);
   if(h == INVALID_HANDLE) return;
   FileWriteString(h, body + "E\n");
   FileClose(h);
  }

void ReadFollowers()
  {
   static datetime last = 0;
   if(TimeGMT() == last) return;
   last = TimeGMT();
   FInfo tmp[];
   int n = 0;
   string fname;
   long fh = FileFindFirst(CP_DIR + Channel + "_F_*.txt", fname, FILE_COMMON);
   if(fh != INVALID_HANDLE)
     {
      do
        {
         int h = FileOpen(CP_DIR + fname, FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ | FILE_SHARE_WRITE);
         if(h == INVALID_HANDLE) continue;
         string line = FileReadString(h);
         string end  = FileReadString(h);
         FileClose(h);
         string f[];
         if(end != "E" || StringSplit(line, ';', f) < 12 || f[0] != "S") continue;
         datetime gmt = (datetime)StringToInteger(f[11]);
         if(TimeGMT() - gmt > 3600) continue;            // gone for an hour: drop it from the list
         ArrayResize(tmp, n + 1);
         tmp[n].login  = StringToInteger(f[1]);
         tmp[n].name   = f[2];
         tmp[n].status = (TimeGMT() - gmt > 10) ? "Follower offline" : f[3];
         tmp[n].copies = (int)StringToInteger(f[4]);
         tmp[n].risk   = f[5];
         tmp[n].daily  = StringToDouble(f[6]);
         tmp[n].total  = StringToDouble(f[7]);
         tmp[n].open   = (int)StringToInteger(f[8]);
         tmp[n].pl     = StringToDouble(f[9]);
         tmp[n].gmt    = gmt;
         n++;
        }
      while(FileFindNext(fh, fname) && n < 20);
      FileFindClose(fh);
     }
   ArrayResize(g_f, n);
   for(int i = 0; i < n; i++) g_f[i] = tmp[i];
   g_fCount = n;
   WriteControl();
  }

// Follower: read what the Master asks (pause me / close copies)
void ReadControl()
  {
   static long seen = 0;
   int h = FileOpen(CtlFile(), FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ | FILE_SHARE_WRITE);
   if(h == INVALID_HANDLE) { g_remotePaused = false; return; }
   bool paused = false, done = false;
   long seq = 0, target = 0;
   long me = AccountInfoInteger(ACCOUNT_LOGIN);
   while(!FileIsEnding(h))
     {
      string line = FileReadString(h);
      string f[];
      int k = StringSplit(line, ';', f);
      if(line == "E") { done = true; break; }
      if(k >= 3 && f[0] == "X") { seq = StringToInteger(f[1]); target = StringToInteger(f[2]); }
      if(k >= 2 && f[0] == "P" && StringToInteger(f[1]) == me) paused = true;
     }
   FileClose(h);
   if(!done) return;                       // half-written: keep the last state
   g_remotePaused = paused;
   // only act on a close command pressed in the last minute, and only once
   if(seq > seen && (long)TimeLocal() - seq < 60 && (target == 0 || target == me))
     {
      seen = seq;
      g_userPaused = true;
      CloseAllCopies("Master pressed Close all");
     }
   else if(seq > seen)
      seen = seq;
  }

// Master: close copies on every Follower (target 0) or on one
void SendClose(const long target)
  {
   if(target == 0) SetMasterPaused(true);
   g_closeSeq = MathMax((long)TimeLocal(), g_closeSeq + 1);
   g_closeTarget = target;
   WriteControl();
   Log(target == 0 ? "Close all copies sent" : "Close copies sent to " + Mask(target));
  }

void SetFollowerPause(const long login, const bool p)
  {
   if(FollowerPausedByMaster(login) != p) ToggleFollowerPause(login);
  }

//+------------------------------------------------------------------+
//| phone control. The Phone link chart talks to the website and     |
//| writes <ch>_phone.txt; the Master only reads that file (fast).   |
//| Each command has an id; the last one done is kept in 5C_PH_<ch>. |
//+------------------------------------------------------------------+
string PhoneFile()  { return CP_DIR + Channel + "_phone.txt"; }
string PhoneDoneGv(){ return "5C_PH_" + Channel; }

void ReadPhone()
  {
   static datetime last = 0;
   if(TimeLocal() == last) return;
   last = TimeLocal();
   int h = FileOpen(PhoneFile(), FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ | FILE_SHARE_WRITE);
   if(h == INVALID_HANDLE) return;
   string lines[];
   int n = 0;
   bool done = false;
   long written = 0;
   while(!FileIsEnding(h) && n < 50)
     {
      string line = FileReadString(h);
      if(line == "E") { done = true; break; }
      if(StringFind(line, "T;") == 0) { written = StringToInteger(StringSubstr(line, 2)); continue; }
      ArrayResize(lines, n + 1);
      lines[n++] = line;
     }
   FileClose(h);
   if(!done) return;                       // half-written: read it again next second
   if((long)TimeLocal() - written > 30) return;   // the Phone link is not running: nothing new to do
   long applied = GlobalVariableCheck(PhoneDoneGv()) ? (long)GlobalVariableGet(PhoneDoneGv()) : 0;
   bool changed = false;
   for(int i = 0; i < n; i++)
     {
      string f[];
      if(StringSplit(lines[i], ';', f) < 3 || f[0] != "C") continue;
      long id = StringToInteger(f[1]);
      if(id <= applied) continue;
      string c = f[2], arg = "";
      int colon = StringFind(c, ":");
      if(colon > 0) { arg = StringSubstr(c, colon + 1); c = StringSubstr(c, 0, colon); }
      long who = StringToInteger(arg);
      if(c == "pause_all")       { SetMasterPaused(true);  Log("Phone: paused all"); }
      else if(c == "resume_all") { SetMasterPaused(false); Log("Phone: resumed all"); }
      else if(c == "pause" && who > 0)  SetFollowerPause(who, true);
      else if(c == "resume" && who > 0) SetFollowerPause(who, false);
      else if(c == "close_all")  SendClose(0);
      else if(c == "close" && who > 0)  SendClose(who);
      applied = id;
      changed = true;
     }
   if(changed)
     {
      GlobalVariableSet(PhoneDoneGv(), (double)applied);
      WriteControl();
     }
  }

//+------------------------------------------------------------------+
//| PHONE LINK role: every 3 s send the Copier state to the website  |
//| and bring back phone commands. Runs on its own chart, so its     |
//| WebRequest wait never touches the Master or a Follower.          |
//+------------------------------------------------------------------+
string   g_lkState = "Starting";
datetime g_lkLast  = 0;
string   g_lkCmd   = "-";
int      g_lkFollowers = 0;

string ReadAll(const string file, const int maxLines = 60)
  {
   int h = FileOpen(file, FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ | FILE_SHARE_WRITE);
   if(h == INVALID_HANDLE) return "";
   string out = "";
   int n = 0;
   while(!FileIsEnding(h) && n++ < maxLines) out += FileReadString(h) + "\n";
   FileClose(h);
   return out;
  }

void LinkTick()
  {
   static uint last = 0;
   if(last != 0 && GetTickCount() - last < 3000) return;
   last = GetTickCount();
   if(MQLInfoInteger(MQL_TESTER)) { g_lkState = "Not in tester"; return; }

   // what we send: Master file, control file (who is paused) and every Follower's status line
   string body = "#M\n" + ReadAll(FileName()) + "#C\n" + ReadAll(CtlFile()) + "#F\n";
   int nf = 0;
   string fname;
   long fh = FileFindFirst(CP_DIR + Channel + "_F_*.txt", fname, FILE_COMMON);
   if(fh != INVALID_HANDLE)
     {
      do { body += ReadAll(CP_DIR + fname, 2); nf++; }
      while(FileFindNext(fh, fname) && nf < 20);
      FileFindClose(fh);
     }
   g_lkFollowers = nf;
   long applied = GlobalVariableCheck(PhoneDoneGv()) ? (long)GlobalVariableGet(PhoneDoneGv()) : 0;
   body += "#A;" + IntegerToString(applied) + "\n";

   string url = LICENSE_SERVER + "/api/copier/sync?account=" + Login() + "&channel=" + Channel;
   string hdr = "Content-Type: text/plain\r\nX-Link-Key: " + Trim(LinkKey) + "\r\n";
   char data[], result[];
   string resHeaders;
   StringToCharArray(body, data, 0, StringLen(body), CP_UTF8);
   ResetLastError();
   int http = WebRequest("POST", url, hdr, 4000, data, result, resHeaders);
   if(http == -1)
     {
      g_lkState = GetLastError() == 4014 ? "Allow WebRequest" : "No internet";
      return;
     }
   string reply = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(http == 401 || http == 403) { g_lkState = StringFind(reply, "key") >= 0 ? "Check link key" : "Not licensed"; return; }
   if(http != 200) { g_lkState = "Website busy"; return; }
   g_lkState = "Online";
   g_lkLast = TimeLocal();

   // write the commands for the Master (C;id;cmd lines, then E)
   string out = "";
   string ln[];
   int k = StringSplit(reply, '\n', ln);
   for(int i = 0; i < k; i++)
      if(StringFind(ln[i], "C;") == 0)
        {
         out += ln[i] + "\n";
         string f[];
         if(StringSplit(ln[i], ';', f) >= 3 && StringToInteger(f[1]) > applied) g_lkCmd = f[2];
        }
   int h = FileOpen(PhoneFile(), FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON | FILE_SHARE_READ);
   if(h == INVALID_HANDLE) return;
   // T line: the Master ignores the file if the link stopped writing it (old taps never fire later)
   FileWriteString(h, "T;" + IntegerToString((long)TimeLocal()) + "\n" + out + "E\n");
   FileClose(h);
  }

//+------------------------------------------------------------------+
//| glass card panel (CCanvas). Keep every text short: MT5 cuts      |
//| chart labels at 63 chars; we keep lines far below that.          |
//+------------------------------------------------------------------+
CCanvas g_cv;
bool    g_cvOk   = false;
bool    g_folded = false;
uint    g_closeArm = 0;         // two-tap confirm for "Close all"
int     g_px = 12, g_py = 24;   // card position on the chart

struct HitBox { int x1, y1, x2, y2; string act; };
HitBox  g_hits[];

color CText  = C'242,242,244';
color CMuted = C'138,138,148';
color CDim   = C'90,90,100';
color COr    = C'255,90,31';
color COr2   = C'255,176,122';
color CGood  = C'38,198,160';
color CBad   = C'240,70,75';
color CWarn  = C'245,165,36';
color CTile  = C'26,26,31';

double g_scale = 1.0;
int S(const double v) { return (int)MathRound(v * g_scale); }

uint A(const color c, const uchar a = 255) { return ColorToARGB(c, a); }

void Hit(const int x, const int y, const int w, const int h, const string act)
  {
   int n = ArraySize(g_hits);
   ArrayResize(g_hits, n + 1);
   g_hits[n].x1 = g_px + x; g_hits[n].y1 = g_py + y;
   g_hits[n].x2 = g_px + x + w; g_hits[n].y2 = g_py + y + h;
   g_hits[n].act = act;
  }

// filled rounded rectangle (opaque colours: we paint over our own glass)
void RR(const int x, const int y, const int w, const int h, int r, const uint argb)
  {
   if(w <= 0 || h <= 0) return;
   if(r > h / 2) r = h / 2;
   if(r > w / 2) r = w / 2;
   for(int row = 0; row < h; row++)
     {
      int dy = (row < r ? r - row : (row > h - 1 - r ? row - (h - 1 - r) : 0));
      int inset = (dy > 0) ? r - (int)MathRound(MathSqrt((double)(r * r - dy * dy))) : 0;
      g_cv.LineHorizontal(x + inset, x + w - 1 - inset, y + row, argb);
     }
  }

void Glass(const int w, const int h)
  {
   g_cv.Erase(0x00000000);
   int r = S(16);
   for(int row = 0; row < h; row++)
     {
      int dy = (row < r ? r - row : (row > h - 1 - r ? row - (h - 1 - r) : 0));
      int inset = (dy > 0) ? r - (int)MathRound(MathSqrt((double)(r * r - dy * dy))) : 0;
      double t = (double)row / MathMax(1, h - 1);
      int c = (int)MathRound(28 - 16 * t);                 // 28 at the top -> 12 at the bottom
      uint fill = ARGB(238, c, c, c + 5);
      uint edge = ARGB((uchar)(row < h / 2 ? 70 : 35), 255, 255, 255);
      if(row == 0 || row == h - 1) { g_cv.LineHorizontal(inset, w - 1 - inset, row, edge); continue; }
      g_cv.PixelSet(inset, row, edge);
      g_cv.PixelSet(w - 1 - inset, row, edge);
      g_cv.LineHorizontal(inset + 1, w - 2 - inset, row, fill);
     }
  }

void Txt(const int x, const int y, const string s, const color c, const int pt = 9, const bool bold = false, const uint align = TA_LEFT | TA_TOP)
  {
   g_cv.FontSet(bold ? "Segoe UI Semibold" : "Segoe UI", -pt * 10, bold ? FW_SEMIBOLD : FW_NORMAL);
   g_cv.TextOut(x, y, s, A(c), align);
  }

void Pill(const int x, const int y, const string s, const color fg, const color bg, const int pt = 7)
  {
   g_cv.FontSet("Segoe UI Semibold", -pt * 10, FW_BOLD);
   int tw = g_cv.TextWidth(s), th = g_cv.TextHeight(s);
   RR(x, y, tw + S(14), th + S(6), S(10), A(bg));
   g_cv.TextOut(x + S(7), y + S(3), s, A(fg), TA_LEFT | TA_TOP);
  }

// right-aligned pill, returns its left x
int PillR(const int xr, const int y, const string s, const color fg, const color bg, const int pt = 7)
  {
   g_cv.FontSet("Segoe UI Semibold", -pt * 10, FW_BOLD);
   int w = g_cv.TextWidth(s) + S(14);
   Pill(xr - w, y, s, fg, bg, pt);
   return xr - w;
  }

void Btn(const int x, const int y, const int w, const int h, const string s, const color fg, const color bg, const string act)
  {
   RR(x, y, w, h, h / 2, A(bg));
   Txt(x + w / 2, y + h / 2, s, fg, 8, true, TA_CENTER | TA_VCENTER);
   Hit(x, y, w, h, act);
  }

void Fuel(const int x, const int y, const int w, const string label, const double left, const double full)
  {
   Txt(x, y, label, CMuted, 8);
   Txt(x + w, y, left < 0 ? "off" : Money(left) + " left", CText, 8, true, TA_RIGHT | TA_TOP);
   int by = y + S(17);
   RR(x, by, w, S(5), S(3), A(C'40,40,46'));
   if(left >= 0 && full > 0)
     {
      double f = MathMax(0.0, MathMin(1.0, left / full));
      color c = f < 0.25 ? CBad : (f < 0.5 ? CWarn : CGood);
      RR(x, by, (int)MathMax(S(5), w * f), S(5), S(3), A(c));
     }
  }

// profit target bar: fills orange as profit grows, teal when reached
void Goal(const int x, const int y, const int w, const double made, const double goal)
  {
   bool hit = made >= goal;
   Txt(x, y, "Target", CMuted, 8);
   Txt(x + w, y, hit ? "Reached" : Money(goal - made) + " to go", hit ? CGood : CText, 8, true, TA_RIGHT | TA_TOP);
   int by = y + S(17);
   RR(x, by, w, S(5), S(3), A(C'40,40,46'));
   double f = goal > 0 ? MathMax(0.0, MathMin(1.0, made / goal)) : 0;
   if(f > 0) RR(x, by, (int)MathMax(S(5), w * f), S(5), S(3), A(hit ? CGood : COr));
  }

color Mix(const color a, const color b, const double t)
  {
   int ar = a & 0xFF, ag = (a >> 8) & 0xFF, ab = (a >> 16) & 0xFF;
   int br = b & 0xFF, bg = (b >> 8) & 0xFF, bb = (b >> 16) & 0xFF;
   return (color)((int)(ar + (br - ar) * t) | ((int)(ag + (bg - ag) * t) << 8) | ((int)(ab + (bb - ab) * t) << 16));
  }
color Tint(const color c) { return Mix(CTile, c, 0.18); }     // soft background for pills

color StatusColor(const string s)
  {
   int k = StatusCode(s);
   return k == 0 ? CGood : (k == 1 ? CWarn : CBad);
  }

void DrawLinkPanel()
  {
   int W = S(260), H = S(134), pad = S(16);
   string nm = PFX + "card";
   if(!g_cvOk)
     {
      g_cvOk = g_cv.CreateBitmapLabel(0, 0, nm, g_px, g_py, W, H, COLOR_FORMAT_ARGB_NORMALIZE);
      if(!g_cvOk) return;
      ObjectSetInteger(0, nm, OBJPROP_HIDDEN, true);
      ObjectSetInteger(0, nm, OBJPROP_SELECTABLE, false);
     }
   else if(g_cv.Width() != W || g_cv.Height() != H) g_cv.Resize(W, H);
   Glass(W, H);
   int x = pad, y = S(14), w = W - 2 * pad;
   Txt(x, y, "5ABI COPIER", CText, 10, true);
   PillR(x + w, y + S(1), "PHONE LINK", COr2, Tint(COr));
   y += S(30);
   bool on = g_lkState == "Online" && TimeLocal() - g_lkLast < 15;
   g_cv.FillCircle(x + S(4), y + S(8), S(4), A(on ? CGood : CWarn));
   Txt(x + S(14), y, on ? "Online" : g_lkState, CText, 9, true);
   Txt(x + w, y + S(1), g_lkLast > 0 ? IntegerToString((long)(TimeLocal() - g_lkLast)) + " s ago" : "", CMuted, 8, false, TA_RIGHT | TA_TOP);
   y += S(26);
   Txt(x, y, "Channel " + Channel + " · " + IntegerToString(g_lkFollowers) + (g_lkFollowers == 1 ? " follower" : " followers"), CMuted, 8);
   y += S(20);
   Txt(x, y, "Last phone tap: " + g_lkCmd, CMuted, 8);
   y += S(20);
   Txt(x, y, Trim(LinkKey) == "" ? "Paste your link key in the inputs" : "Control it on 5abifx.com/copier", CDim, 7);
   g_cv.Update();
  }

void DrawPanel()
  {
   if(!ShowPanel) return;
   if(Role == ROLE_LINK) { DrawLinkPanel(); return; }
   ArrayResize(g_hits, 0);
   bool master = (Role == ROLE_MASTER);
   int W = S(300), pad = S(16);
   if(!AccountAllowed())              g_status = "Wrong account";
   else if(!LicenseIsValid())         g_status = "Not licensed";

   //--- work out the height first
   int H;
   int nTrades = 0;
   for(int i = 0; i < PositionsTotal(); i++)
     {
      ulong t = PositionGetTicket(i);
      if(t == 0) continue;
      if(!master && PositionGetInteger(POSITION_MAGIC) != CP_MAGIC) continue;
      nTrades++;
     }
   int shownTrades = MathMin(nTrades, 4);
   int shownF = MathMin(g_fCount, 6);
   if(g_folded) { W = S(150); H = S(34); }
   else if(master) H = S(44 + 30 + 66 + 12) + (shownTrades > 0 ? S(10 + 22 * shownTrades) : 0) +
                       S(26) + (shownF > 0 ? S(40 * shownF) : S(24)) + S(12 + 30 + 22);
   else H = S(44 + 30 + 66 + 12 + 54 + (TargetPct > 0 ? 27 : 0)) + (shownTrades > 0 ? S(10 + 22 * shownTrades) : 0) + S(12 + 30 + 22);

   string nm = PFX + "card";
   if(!g_cvOk)
     {
      g_cvOk = g_cv.CreateBitmapLabel(0, 0, nm, g_px, g_py, W, H, COLOR_FORMAT_ARGB_NORMALIZE);
      if(!g_cvOk) return;
      ObjectSetInteger(0, nm, OBJPROP_HIDDEN, true);
      ObjectSetInteger(0, nm, OBJPROP_SELECTABLE, false);
     }
   else if(g_cv.Width() != W || g_cv.Height() != H) g_cv.Resize(W, H);
   Glass(W, H);

   color sc = StatusColor(g_status);
   if(g_folded)
     {
      g_cv.FillCircle(S(16), H / 2, S(4), A(sc));
      Txt(S(28), H / 2, master ? "COPIER · MASTER" : "COPIER", CText, 8, true, TA_LEFT | TA_VCENTER);
      Hit(0, 0, W, H, "fold");
      g_cv.Update();
      return;
     }

   int x = pad, y = S(14), w = W - 2 * pad;
   //--- header
   Txt(x, y, "5ABI COPIER", CText, 10, true);
   PillR(x + w, y + S(1), master ? "MASTER" : "FOLLOWER", master ? COr2 : CGood, Tint(master ? COr : CGood));
   Hit(0, 0, W - S(100), S(36), "fold");
   y += S(30);

   //--- status line
   g_cv.FillCircle(x + S(4), y + S(8), S(4), A(sc));
   string st = g_status;
   if(!master && g_status == "Copying" && g_mLogin > 0) st = "Copying " + Mask(g_mLogin);
   if(master && g_status == "Sending") st = "Sending to " + IntegerToString(g_fCount) + (g_fCount == 1 ? " follower" : " followers");
   if(!master && g_remotePaused && g_status != "Copying") st = "Paused by Master";
   if(!master && g_status == "Copying" && g_wait != "") st = g_wait;
   Txt(x + S(14), y, st, CText, 9, true);
   string sub = master ? (g_lastWrite > 0 ? IntegerToString((long)(TimeGMT() - g_lastWrite)) + " s ago" : "")
                       : (g_delayN > 0 ? (g_delaySum / g_delayN < 1 ? "under 1 s" : DoubleToString(g_delaySum / g_delayN, 1) + " s") : "");
   Txt(x + w, y + S(1), sub, CMuted, 8, false, TA_RIGHT | TA_TOP);
   y += S(30);

   //--- two big tiles
   int tw = (w - S(10)) / 2, th = S(60);
   RR(x, y, tw, th, S(12), A(CTile));
   RR(x + tw + S(10), y, tw, th, S(12), A(CTile));
   if(master)
     {
      int online = 0;
      for(int i = 0; i < g_fCount; i++) if(TimeGMT() - g_f[i].gmt <= 10) online++;
      Txt(x + S(10), y + S(8), "Followers online", CMuted, 8);
      Txt(x + S(10), y + S(24), IntegerToString(online) + (g_fCount > online ? " / " + IntegerToString(g_fCount) : ""), CText, 15, true);
      Txt(x + tw + S(20), y + S(8), "Open trades", CMuted, 8);
      Txt(x + tw + S(20), y + S(24), IntegerToString(g_mCount), CText, 15, true);
     }
   else
     {
      string r1 = g_lastRisk, r2 = "";
      int p = StringFind(g_lastRisk, " (M ");
      if(p > 0) { r1 = StringSubstr(g_lastRisk, 0, p); r2 = "Master " + StringSubstr(g_lastRisk, p + 4, StringLen(g_lastRisk) - p - 5); }
      Txt(x + S(10), y + S(8), "Last risk", CMuted, 8);
      Txt(x + S(10), y + S(22), r1, CText, 14, true);
      Txt(x + S(10), y + S(44), r2, CDim, 7);
      string modes[] = {"Balance ratio", "Risk %", "Multiplier", "Same lots", "Fixed lot", "Same risk %"};
      Txt(x + tw + S(20), y + S(8), "Copied today", CMuted, 8);
      Txt(x + tw + S(20), y + S(22), IntegerToString(g_copiedToday), CText, 14, true);
      Txt(x + tw + S(20), y + S(44), modes[(int)LotMode], CDim, 7);
     }
   y += th + S(12);

   //--- Follower: room left (fuel bars like KATANA)
   if(!master)
     {
      double eq = AccountInfoDouble(ACCOUNT_EQUITY);
      Fuel(x, y, w, "Daily room", StopDailyLossPct > 0 ? eq - DailyFloor() : -1, RulesBase() * StopDailyLossPct / 100.0);
      Fuel(x, y + S(27), w, "Total room", StopMaxLossPct > 0 ? eq - MaxFloor() : -1, RulesBase() * StopMaxLossPct / 100.0);
      y += S(54);
      if(TargetPct > 0)
        {
         double goal = RulesBase() * TargetPct / 100.0;
         // bar fills as profit grows: "left" = profit made so far
         Goal(x, y, w, MathMax(0.0, eq - RulesBase()), goal);
         y += S(27);
        }
     }

   //--- open trades
   if(shownTrades > 0)
     {
      y += S(10);
      int k = 0;
      for(int i = 0; i < PositionsTotal() && k < 4; i++)
        {
         ulong t = PositionGetTicket(i);
         if(t == 0) continue;
         if(!master && PositionGetInteger(POSITION_MAGIC) != CP_MAGIC) continue;
         bool buy = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY;
         double pl = PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
         Pill(x, y, buy ? "BUY" : "SELL", buy ? CGood : CBad, Tint(buy ? CGood : CBad), 7);
         Txt(x + S(42), y + S(1), PositionGetString(POSITION_SYMBOL) + "  " + DoubleToString(PositionGetDouble(POSITION_VOLUME), 2), CText, 8);
         Txt(x + w, y + S(1), (pl >= 0 ? "+" : "") + Money(pl), pl >= 0 ? CGood : CBad, 8, true, TA_RIGHT | TA_TOP);
         y += S(22);
         k++;
        }
      if(nTrades > 4) Txt(x + w, y - S(4), "+" + IntegerToString(nTrades - 4) + " more", CDim, 7, false, TA_RIGHT | TA_TOP);
     }

   //--- Master: every Follower, with its own pause
   if(master)
     {
      y += S(6);
      Txt(x, y, "Followers", CMuted, 8);
      y += S(20);
      if(g_fCount == 0)
        {
         Txt(x, y, "None yet. Use channel " + Channel, CDim, 8);
         y += S(24);
        }
      for(int i = 0; i < shownF; i++)
        {
         RR(x, y, w, S(34), S(10), A(CTile));
         string fst = FollowerPausedByMaster(g_f[i].login) ? "Paused here" : g_f[i].status;
         g_cv.FillCircle(x + S(12), y + S(17), S(4), A(StatusColor(fst)));
         Txt(x + S(24), y + S(3), g_f[i].name + " " + Mask(g_f[i].login), CText, 8, true);
         string line2 = IntegerToString(g_f[i].copies) + " today · " +
                        (g_f[i].daily >= 0 ? Money(g_f[i].daily) + " room" : fst);
         Txt(x + S(24), y + S(18), line2, CMuted, 7);
         if(g_f[i].open > 0)
            Txt(x + w - S(44), y + S(10), (g_f[i].pl >= 0 ? "+" : "") + Money(g_f[i].pl), g_f[i].pl >= 0 ? CGood : CBad, 8, true, TA_RIGHT | TA_TOP);
         bool p = FollowerPausedByMaster(g_f[i].login);
         Btn(x + w - S(36), y + S(5), S(30), S(24), p ? "Go" : "II", p ? CGood : CText, p ? Tint(CGood) : C'44,44,50',
             "fp" + IntegerToString(g_f[i].login));
         y += S(40);
        }
     }

   //--- buttons
   y += S(6);
   int bw = (w - S(8)) / 2, bh = S(26);
   bool armed = g_closeArm > 0 && GetTickCount() - g_closeArm < 3000;
   if(master)
     {
      Btn(x, y, bw, bh, g_masterPaused ? "Resume all" : "Pause all", g_masterPaused ? C'10,10,11' : CText,
          g_masterPaused ? CText : C'44,44,50', "pause");
      Btn(x + bw + S(8), y, bw, bh, armed ? "Tap again" : "Close all copies", CBad, Tint(CBad), "close");
     }
   else
     {
      Btn(x, y, bw, bh, g_userPaused ? "Resume" : "Pause", g_userPaused ? C'10,10,11' : CText,
          g_userPaused ? CText : C'44,44,50', "pause");
      Btn(x + bw + S(8), y, bw, bh, armed ? "Tap again" : "Close copies", CBad, Tint(CBad), "close");
     }
   y += bh + S(8);

   //--- last event
   string ev = g_lastEvent;
   if(StringLen(ev) > 44) ev = StringSubstr(ev, 0, 44);
   Txt(x, y, ev, CDim, 7);
   g_cv.Update();
  }

void OnPanelClick(const int cx, const int cy)
  {
   for(int i = ArraySize(g_hits) - 1; i >= 0; i--)
     {
      if(cx < g_hits[i].x1 || cx > g_hits[i].x2 || cy < g_hits[i].y1 || cy > g_hits[i].y2) continue;
      string a = g_hits[i].act;
      if(a == "fold") g_folded = !g_folded;
      else if(a == "pause")
        {
         if(Role == ROLE_MASTER)
           {
            SetMasterPaused(!g_masterPaused);
            Log(g_masterPaused ? "Paused all: no new copies" : "Resumed all");
           }
         else
           {
            g_userPaused = !g_userPaused;
            Log(g_userPaused ? "Paused" : "Resumed");
           }
        }
      else if(a == "close")
        {
         if(g_closeArm == 0 || GetTickCount() - g_closeArm >= 3000) { g_closeArm = GetTickCount(); }
         else
           {
            g_closeArm = 0;
            if(Role == ROLE_MASTER)
              {
               SendClose(0);
              }
            else
              {
               g_userPaused = true;
               CloseAllCopies("you pressed Close copies");
              }
           }
        }
      else if(StringFind(a, "fp") == 0)
        {
         ToggleFollowerPause(StringToInteger(StringSubstr(a, 2)));
         WriteControl();
        }
      DrawPanel();
      ChartRedraw();
      return;
     }
  }

//+------------------------------------------------------------------+
//| events                                                           |
//+------------------------------------------------------------------+
int OnInit()
  {
   if(Trim(Channel) == "")
     {
      Alert("5ABI Copier: Channel cannot be empty");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(Role == ROLE_LINK && Trim(LinkKey) == "")
      Print("5ABI Copier: Phone link needs your link key from 5abifx.com/copier");
   int lic = LicenseOnInit();
   if(lic != INIT_SUCCEEDED) return lic;
   g_scale = MathMax(1.0, TerminalInfoInteger(TERMINAL_SCREEN_DPI) / 96.0);
   g_trade.SetExpertMagicNumber(CP_MAGIC);
   g_trade.SetDeviationInPoints(SlippagePoints);
   g_trade.SetAsyncMode(false);
   g_startMs = GetTickCount();
   if(Role == ROLE_FOLLOWER)
     {
      UpdateDay();
      CleanOldDone();
     }
   else if(Role == ROLE_MASTER)
      LoadMasterControls();
   // the Phone link only needs a slow timer; Master and Follower check every TimerMs
   EventSetMillisecondTimer(Role == ROLE_LINK ? 500 : MathMax(50, TimerMs));   // replaces the licence's 60 s timer; it still runs below
   g_status = "Starting";
   DrawPanel();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   LicenseOnDeinit();
   if(g_cvOk) g_cv.Destroy();
   ObjectsDeleteAll(0, PFX);
   ChartRedraw();
  }

void OnTimer()
  {
   static uint lastDraw = 0, deferFrom = 0;
   // The hourly licence check can wait up to 2.5 s for the website. Never run it in the
   // 15 s after a copy action: wait for a quiet moment (at most 5 minutes late).
   if(TimeLocal() >= g_licNextCheck)
     {
      bool busy = Role != ROLE_LINK && g_activityMs != 0 && GetTickCount() - g_activityMs < 15000;
      if(busy && deferFrom == 0) deferFrom = GetTickCount();
      if(!busy || GetTickCount() - deferFrom > 300000) { deferFrom = 0; LicenseOnTimer(); }
     }
   if(AccountAllowed() && AccountInfoInteger(ACCOUNT_LOGIN) > 0)
     {
      if(Role == ROLE_LINK)
        {
         if(LicenseIsValid()) LinkTick();
         else g_lkState = "Not licensed";
        }
      else if(Role == ROLE_MASTER)
        {
         ReadPhone();
         if(LicenseIsValid()) MasterTick();
         ReadFollowers();
        }
      else
        {
         ReadControl();
         FollowerTick();
         WriteFollowerStatus();
        }
     }
   if(GetTickCount() - lastDraw >= 500)
     {
      lastDraw = GetTickCount();
      DrawPanel();
      ChartRedraw();
     }
  }

void OnTick() { }

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
  {
   if(id == CHARTEVENT_CLICK) OnPanelClick((int)lparam, (int)dparam);
  }
//+------------------------------------------------------------------+
