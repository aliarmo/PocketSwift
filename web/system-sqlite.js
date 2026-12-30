// Use the SDK's SQLite module. Never load C headers, compiler flags, or
// module maps from an imported repository. Swift cannot call these variadic
// functions directly, so expose just their typed database configuration forms.
export const sqliteHeader=`#pragma once
#include <sqlite3.h>
#include <string.h>

static inline void _registerErrorLogCallback(void (*handler)(void *, int, const char *)) {
  (void)sqlite3_config(SQLITE_CONFIG_LOG, handler, (void *)0);
}
static inline void pocket_set_dqs(sqlite3 *connection, int enable) {
  (void)sqlite3_db_config(connection, SQLITE_DBCONFIG_DQS_DML, enable, (int *)0);
  (void)sqlite3_db_config(connection, SQLITE_DBCONFIG_DQS_DDL, enable, (int *)0);
}
static inline void _enableDoubleQuotedStringLiterals(sqlite3 *connection) {
  pocket_set_dqs(connection, 1);
}
static inline void _disableDoubleQuotedStringLiterals(sqlite3 *connection) {
  pocket_set_dqs(connection, 0);
}
`
export const sqliteSystemFiles={
  'CSQLite.h':sqliteHeader,
  'module.modulemap':'module CSQLite [system] { header "CSQLite.h" link "sqlite3" export * }\n',
}
