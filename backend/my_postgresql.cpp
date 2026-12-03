// MyPostgres.cpp
#include "my_postgresql.h"
#include <regex>
#include <algorithm>
#include <sstream>
#include <set>
#include "clauses/common.h"
#include "limits.h"
#include "metrics.h"
#include "sql_guard.h"

using namespace pqxx;

namespace
{
    std::string quote_ident(const std::string &name)
    {
        std::string out = "\"";
        for (char c : name)
        {
            if (c == '"')
                out += "\"\"";
            else
                out += c;
        }
        out += '"';
        return out;
    }

    // Catalog privileges plus a non-superuser probe of SELECT/INSERT/UPDATE/DELETE.
    // The probe role is created inside a savepoint and rolled back.
    void append_privilege_rows(work &tx, std::vector<std::vector<std::string>> &rows)
    {
        auto acl = tx.exec(
            "SELECT c.relname, "
            "CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END, "
            "acl.privilege_type, "
            "CASE WHEN acl.is_grantable THEN 'with-grant' ELSE 'no-grant' END "
            "FROM pg_class c "
            "JOIN pg_namespace n ON n.oid = c.relnamespace "
            "CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r'::\"char\", c.relowner))) AS acl "
            "LEFT JOIN pg_roles r ON r.oid = acl.grantee "
            "WHERE n.nspname = current_schema() AND c.relkind IN ('r','v','p') "
            "ORDER BY 1, 2, 3");
        for (const auto &row : acl)
        {
            rows.push_back({"priv", row[0].c_str(), row[1].is_null() ? "" : row[1].c_str(), row[2].c_str(), row[3].c_str()});
        }
        auto schema_acl = tx.exec(
            "SELECT CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END, acl.privilege_type "
            "FROM pg_namespace n "
            "CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n'::\"char\", n.nspowner))) AS acl "
            "LEFT JOIN pg_roles r ON r.oid = acl.grantee "
            "WHERE n.nspname = current_schema() "
            "ORDER BY 1, 2");
        for (const auto &row : schema_acl)
        {
            rows.push_back({"schema-priv", row[0].is_null() ? "" : row[0].c_str(), row[1].c_str()});
        }
        auto column_acl = tx.exec(
            "SELECT c.relname, a.attname, "
            "CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END, "
            "acl.privilege_type, "
            "CASE WHEN acl.is_grantable THEN 'with-grant' ELSE 'no-grant' END "
            "FROM pg_attribute a "
            "JOIN pg_class c ON c.oid = a.attrelid "
            "JOIN pg_namespace n ON n.oid = c.relnamespace "
            "CROSS JOIN LATERAL aclexplode(a.attacl) AS acl "
            "LEFT JOIN pg_roles r ON r.oid = acl.grantee "
            "WHERE n.nspname = current_schema() AND a.attacl IS NOT NULL AND a.attnum > 0 "
            "ORDER BY 1, 2, 3, 4");
        for (const auto &row : column_acl)
        {
            rows.push_back({"col-priv", row[0].c_str(), row[1].c_str(), row[2].is_null() ? "" : row[2].c_str(), row[3].c_str(), row[4].c_str()});
        }
        auto db_acl = tx.exec(
            "SELECT CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END, acl.privilege_type, "
            "CASE WHEN acl.is_grantable THEN 'with-grant' ELSE 'no-grant' END "
            "FROM pg_database d "
            "CROSS JOIN LATERAL aclexplode(COALESCE(d.datacl, acldefault('d'::\"char\", d.datdba))) AS acl "
            "LEFT JOIN pg_roles r ON r.oid = acl.grantee "
            "WHERE d.datname = current_database() "
            "ORDER BY 1, 2");
        for (const auto &row : db_acl)
        {
            rows.push_back({"db-priv", row[0].is_null() ? "" : row[0].c_str(), row[1].c_str(), row[2].c_str()});
        }
        auto members = tx.exec(
            "SELECT r.rolname, m.rolname FROM pg_auth_members am "
            "JOIN pg_roles r ON r.oid = am.roleid "
            "JOIN pg_roles m ON m.oid = am.member "
            "WHERE r.rolname <> current_user AND m.rolname <> current_user "
            "ORDER BY 1, 2");
        for (const auto &row : members)
        {
            rows.push_back({"member", row[0].c_str(), row[1].c_str()});
        }
        auto defaults = tx.exec(
            "SELECT pg_get_userbyid(d.defaclrole), "
            "CASE WHEN d.defaclnamespace = 0 THEN '' ELSE n.nspname END, "
            "d.defaclobjtype::text, "
            "CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END, "
            "acl.privilege_type, "
            "CASE WHEN acl.is_grantable THEN 'with-grant' ELSE 'no-grant' END "
            "FROM pg_default_acl d "
            "LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace "
            "CROSS JOIN LATERAL aclexplode(d.defaclacl) AS acl "
            "LEFT JOIN pg_roles r ON r.oid = acl.grantee "
            "WHERE d.defaclnamespace = 0 OR n.nspname = current_schema() "
            "ORDER BY 1, 2, 3, 4, 5");
        for (const auto &row : defaults)
        {
            rows.push_back({"default-priv", row[0].c_str(), row[1].is_null() ? "" : row[1].c_str(), row[2].c_str(), row[3].is_null() ? "" : row[3].c_str(), row[4].c_str(), row[5].c_str()});
        }
        auto roles = tx.exec(
            "SELECT rolname, rolcanlogin::text FROM pg_roles "
            "WHERE rolname <> current_user AND NOT rolsuper AND rolname NOT LIKE 'pg\\_%' "
            "ORDER BY 1");
        for (const auto &row : roles)
        {
            rows.push_back({"role", row[0].c_str(), row[1].c_str()});
        }

        std::vector<std::string> tables;
        auto table_names = tx.exec(
            "SELECT c.relname FROM pg_class c "
            "JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = current_schema() AND c.relkind IN ('r','v') "
            "ORDER BY 1 LIMIT 8");
        for (const auto &row : table_names)
            tables.push_back(row[0].c_str());

        std::set<std::string> grantees;
        for (const auto &row : rows)
        {
            if (row.size() > 2 && row[0] == "priv" && row[2] != "PUBLIC" && !row[2].empty())
                grantees.insert(row[2]);
            if (row.size() > 1 && row[0] == "schema-priv" && row[1] != "PUBLIC" && !row[1].empty())
                grantees.insert(row[1]);
        }
        auto me = tx.exec("SELECT current_user");
        if (!me.empty())
            grantees.erase(std::string(me[0][0].c_str()));

        auto sql_lit = [](const std::string &value) {
            std::string out = "'";
            for (char c : value)
            {
                if (c == '\'')
                    out += "''";
                else
                    out += c;
            }
            out += '\'';
            return out;
        };
        auto first_column = [&](const std::string &table) -> std::string {
            auto cols = tx.exec(
                "SELECT a.attname FROM pg_attribute a "
                "JOIN pg_class c ON c.oid = a.attrelid "
                "JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = current_schema() AND c.relname = " + sql_lit(table) +
                " AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum LIMIT 1");
            return cols.empty() ? "" : std::string(cols[0][0].c_str());
        };
        auto attempt_sql = [&](const std::string &table, const std::string &action) -> std::string {
            if (action == "SELECT")
                return "SELECT 1 FROM " + quote_ident(table) + " LIMIT 0";
            if (action == "INSERT")
                return "INSERT INTO " + quote_ident(table) + " SELECT * FROM " + quote_ident(table) + " WHERE false";
            if (action == "DELETE")
                return "DELETE FROM " + quote_ident(table) + " WHERE false";
            std::string col = first_column(table);
            if (col.empty())
                return "";
            return "UPDATE " + quote_ident(table) + " SET " + quote_ident(col) + " = " + quote_ident(col) + " WHERE false";
        };
        auto probe = [&](const std::vector<std::string> &setup, const std::string &label) {
            const char *actions[] = {"SELECT", "INSERT", "UPDATE", "DELETE"};
            tx.exec("SAVEPOINT priv_probe");
            try
            {
                for (const auto &step : setup)
                    tx.exec(step);
                for (const auto &table : tables)
                {
                    for (const char *action : actions)
                    {
                        std::string sql = attempt_sql(table, action);
                        std::string outcome = "denied";
                        tx.exec("SAVEPOINT priv_action");
                        try
                        {
                            if (!sql.empty())
                            {
                                tx.exec(sql);
                                outcome = "allowed";
                            }
                            tx.exec("ROLLBACK TO SAVEPOINT priv_action");
                        }
                        catch (const std::exception &)
                        {
                            tx.exec("ROLLBACK TO SAVEPOINT priv_action");
                            outcome = "denied";
                        }
                        rows.push_back({"probe", table, label, action, outcome});
                    }
                }
                tx.exec("ROLLBACK TO SAVEPOINT priv_probe");
            }
            catch (const std::exception &)
            {
                tx.exec("ROLLBACK TO SAVEPOINT priv_probe");
                for (const auto &table : tables)
                {
                    for (const char *action : actions)
                        rows.push_back({"probe", table, label, action, "unavailable"});
                }
            }
        };

        // A role with no grants shows what PUBLIC is allowed to do.
        probe({"CREATE ROLE sqlam_priv_probe NOLOGIN NOSUPERUSER", "GRANT sqlam_priv_probe TO CURRENT_USER", "SET LOCAL ROLE sqlam_priv_probe"}, "PUBLIC");
        int probed = 0;
        for (const auto &role : grantees)
        {
            if (probed >= 8)
                break;
            if (role == "sqlam_priv_probe")
                continue;
            probe({"GRANT " + quote_ident(role) + " TO CURRENT_USER", "SET LOCAL ROLE " + quote_ident(role)}, role);
            probed++;
        }
        // The result comparison keeps three fields, so the rest of each privilege row is packed into the third.
        for (auto &row : rows)
        {
            if (row.size() <= 3)
                continue;
            std::string info = row[2];
            for (size_t i = 3; i < row.size(); ++i)
            {
                info += " ";
                info += row[i];
            }
            row = {row[0], row[1], info};
        }
        std::sort(rows.begin(), rows.end());
    }
}

MyPostgres::MyPostgres()
    : conn() // uses PGSERVICE or environment defaults
{
    if (!conn.is_open())
    {
        throw std::runtime_error("Postgres connection failed (check PGSERVICE)");
    }
}
MyPostgres::MyPostgres(const std::string &conninfo)
    : conn(conninfo)
{
    if (!conn.is_open())
    {
        throw std::runtime_error("Postgres connection failed for '" + conninfo + "'");
    }
}

std::vector<std::vector<std::string>>
MyPostgres::execute_query_select(const std::string &query, std::string &error)
{
    std::vector<std::vector<std::string>> data;
    try
    {
        work tx{conn};
        // Apply statement timeout if configured
        auto &limits = get_limits();
        if (limits.statement_timeout_ms > 0)
        {
            std::ostringstream st;
            st << "SET LOCAL statement_timeout = " << limits.statement_timeout_ms << ";";
            tx.exec(st.str());
        }
        std::string rewritten = maybe_inject_limit(query, get_limits());
        auto res = tx.exec(rewritten);
        for (auto const &row : res)
        {
            std::vector<std::string> rec;
            rec.reserve(row.size());
            for (auto const &field : row)
            {
                rec.push_back(field.c_str());
            }
            auto &limits2 = get_limits();
            if (limits2.max_select_rows > 0 && data.size() >= limits2.max_select_rows)
            {
                Metrics::increment_select_truncated();
                data.push_back({"__TRUNCATED__", "row_limit_exceeded"});
                break;
            }
            data.push_back(std::move(rec));
        }
        tx.abort(); // rollback
    }
    catch (const sql_error &e)
    {
        error = e.what();
    }
    return data;
}

std::vector<std::vector<std::string>>
MyPostgres::execute_query_not_select(const std::string &query, std::string &error)
{
    std::vector<std::vector<std::string>> data;

    // Strip explicit transaction keywords
    std::regex txrx(R"(\b(begin|commit|rollback)\b)", std::regex::icase);
    std::string clean_q = std::regex_replace(query, txrx, "");

    try
    {
        work tx{conn};
        auto schema_res = tx.exec("SELECT current_schema()");
        if (schema_res.empty() || schema_res[0][0].is_null())
            throw std::runtime_error("no current schema");
        const std::string snap_lit = conn.quote(schema_res[0][0].c_str());

        // 1) Snapshot tables before
        std::vector<std::string> before_tables;
        {
            auto tbls = tx.exec(
                "SELECT tablename FROM pg_catalog.pg_tables "
                "WHERE schemaname=" + snap_lit);
            for (auto const &r : tbls)
            {
                before_tables.push_back(r[0].c_str());
            }
        }

        // Capture view definitions before executing the query
        std::map<std::string, std::string> before_views;
        {
            auto res = tx.exec(
                "SELECT viewname, definition FROM pg_catalog.pg_views "
                "WHERE schemaname=" + snap_lit);
            for (auto const &row : res)
            {
                before_views[row[0].c_str()] = row[1].c_str();
            }
        }

        // 2) Snapshot full data before (bounded)
        std::map<std::string, std::vector<std::vector<std::string>>> before_state;
        for (auto const &tbl : before_tables)
        {
            std::ostringstream q;
            q << "SELECT * FROM \"" << tbl << "\";";
            auto res = tx.exec(q.str());
            std::vector<std::vector<std::string>> rows;
            rows.reserve(res.size());
            for (auto const &r : res)
            {
                std::vector<std::string> rec;
                rec.reserve(r.size());
                for (auto const &f : r)
                {
                    rec.push_back(f.c_str());
                }
                rows.push_back(std::move(rec));
                auto &limits = get_limits();
                if (limits.max_snapshot_rows > 0 && rows.size() >= limits.max_snapshot_rows)
                {
                    Metrics::increment_snapshot_truncated();
                    rows.push_back({"__SNAPSHOT_TRUNCATED__"});
                    break;
                }
            }
            before_state[tbl] = std::move(rows);
        }

        // 3) Snapshot schema before
        std::map<std::string, std::vector<std::string>> before_schema;
        for (auto const &tbl : before_tables)
        {
            std::ostringstream q;
            q << "SELECT column_name FROM information_schema.columns "
                 "WHERE table_schema=" << snap_lit << " AND table_name='"
              << tbl << "' ORDER BY ordinal_position;";
            auto res = tx.exec(q.str());
            std::vector<std::string> cols;
            cols.reserve(res.size());
            for (auto const &r : res)
            {
                cols.push_back(r[0].c_str());
            }
            before_schema[tbl] = std::move(cols);
        }

        // capture column types before
        std::map<std::string, std::vector<std::string>> before_types;
        for (auto const &tbl : before_tables)
        {
            std::ostringstream q;
            q << "SELECT data_type FROM information_schema.columns "
                 "WHERE table_schema=" << snap_lit << " AND table_name='"
              << tbl << "' ORDER BY ordinal_position;";
            auto res = tx.exec(q.str());
            std::vector<std::string> types;
            types.reserve(res.size());
            for (auto const &r : res)
            {
                types.push_back(r[0].c_str());
            }
            before_types[tbl] = std::move(types);
        }

        // capture check constraints before
        std::map<std::string, std::vector<std::string>> before_checks;
        for (auto const &tbl : before_tables)
        {
            std::ostringstream q;
            q << "SELECT c.conname, pg_get_constraintdef(c.oid) "
                 "FROM pg_constraint c "
                 "JOIN pg_class t ON c.conrelid = t.oid "
                 "JOIN pg_namespace n ON t.relnamespace = n.oid "
                 "WHERE n.nspname=" << snap_lit << " AND t.relname='"
              << tbl << "' AND c.contype='c';";
            auto res = tx.exec(q.str());
            std::vector<std::string> defs;
            defs.reserve(res.size());
            for (auto const &r : res)
            {
                std::ostringstream def;
                def << r[0].c_str() << ": " << r[1].c_str();
                defs.push_back(def.str());
            }
            std::sort(defs.begin(), defs.end());
            before_checks[tbl] = std::move(defs);
        }

        // 4) Execute user DDL/DML
        try
        {
            tx.exec(clean_q);
        }
        catch (const sql_error &e)
        {
            std::string msg = e.what();
            std::string lower = msg;
            std::transform(lower.begin(), lower.end(), lower.begin(), ::tolower);

            if (lower.find("constraint") != std::string::npos)
            {
                std::vector<std::string> row = {"constraint error"};
                if (lower.find("unique") != std::string::npos ||
                    lower.find("primary key") != std::string::npos)
                {
                    row.push_back("unique constraint");
                }
                else if (lower.find("foreign key") != std::string::npos)
                {
                    row.push_back("foreign key constraint");
                }
                else if (lower.find("check") != std::string::npos)
                {
                    row.push_back("check constraint");
                }
                else if (lower.find("not null") != std::string::npos)
                {
                    row.push_back("not null constraint");
                }
                else
                {
                    row.push_back("other constraint");
                }
                data.push_back(std::move(row));
            }
            else if (lower.find("permission") != std::string::npos ||
                     lower.find("access denied") != std::string::npos)
            {
                data.push_back({"permission error", "access denied"});
            }
            tx.abort();
            return data;
        }

        // 5) Snapshot tables after
        std::vector<std::string> after_tables;
        {
            auto tbls = tx.exec(
                "SELECT tablename FROM pg_catalog.pg_tables "
                "WHERE schemaname=" + snap_lit);
            for (auto const &r : tbls)
            {
                after_tables.push_back(r[0].c_str());
            }
        }

        // Capture view definitions after executing the query
        std::map<std::string, std::string> after_views;
        {
            auto res = tx.exec(
                "SELECT viewname, definition FROM pg_catalog.pg_views "
                "WHERE schemaname=" + snap_lit);
            for (auto const &row : res)
            {
                after_views[row[0].c_str()] = row[1].c_str();
            }
        }

        // 6) Snapshot full data after (bounded)
        std::map<std::string, std::vector<std::vector<std::string>>> after_state;
        for (auto const &tbl : after_tables)
        {
            std::ostringstream q;
            q << "SELECT * FROM \"" << tbl << "\";";
            auto res = tx.exec(q.str());
            std::vector<std::vector<std::string>> rows;
            rows.reserve(res.size());
            for (auto const &r : res)
            {
                std::vector<std::string> rec;
                rec.reserve(r.size());
                for (auto const &f : r)
                {
                    rec.push_back(f.c_str());
                }
                rows.push_back(std::move(rec));
                auto &limits = get_limits();
                if (limits.max_snapshot_rows > 0 && rows.size() >= limits.max_snapshot_rows)
                {
                    Metrics::increment_snapshot_truncated();
                    rows.push_back({"__SNAPSHOT_TRUNCATED__"});
                    break;
                }
            }
            after_state[tbl] = std::move(rows);
        }

        // 7) Snapshot schema after
        std::map<std::string, std::vector<std::string>> after_schema;
        for (auto const &tbl : after_tables)
        {
            std::ostringstream q;
            q << "SELECT column_name FROM information_schema.columns "
                 "WHERE table_schema=" << snap_lit << " AND table_name='"
              << tbl << "' ORDER BY ordinal_position;";
            auto res = tx.exec(q.str());
            std::vector<std::string> cols;
            cols.reserve(res.size());
            for (auto const &r : res)
            {
                cols.push_back(r[0].c_str());
            }
            after_schema[tbl] = std::move(cols);
        }

        // capture column types after
        std::map<std::string, std::vector<std::string>> after_types;
        for (auto const &tbl : after_tables)
        {
            std::ostringstream q;
            q << "SELECT data_type FROM information_schema.columns "
                 "WHERE table_schema=" << snap_lit << " AND table_name='"
              << tbl << "' ORDER BY ordinal_position;";
            auto res = tx.exec(q.str());
            std::vector<std::string> types;
            types.reserve(res.size());
            for (auto const &r : res)
            {
                types.push_back(r[0].c_str());
            }
            after_types[tbl] = std::move(types);
        }

        // capture check constraints after
        std::map<std::string, std::vector<std::string>> after_checks;
        for (auto const &tbl : after_tables)
        {
            std::ostringstream q;
            q << "SELECT c.conname, pg_get_constraintdef(c.oid) "
                 "FROM pg_constraint c "
                 "JOIN pg_class t ON c.conrelid = t.oid "
                 "JOIN pg_namespace n ON t.relnamespace = n.oid "
                 "WHERE n.nspname=" << snap_lit << " AND t.relname='"
              << tbl << "' AND c.contype='c';";
            auto res = tx.exec(q.str());
            std::vector<std::string> defs;
            defs.reserve(res.size());
            for (auto const &r : res)
            {
                std::ostringstream def;
                def << r[0].c_str() << ": " << r[1].c_str();
                defs.push_back(def.str());
            }
            std::sort(defs.begin(), defs.end());
            after_checks[tbl] = std::move(defs);
        }

        std::vector<std::vector<std::string>> privilege_rows;
        if (sql_affects_privileges(clean_q))
        {
            tx.exec("SAVEPOINT priv_capture");
            try
            {
                append_privilege_rows(tx, privilege_rows);
                tx.exec("RELEASE SAVEPOINT priv_capture");
            }
            catch (const std::exception &)
            {
                try
                {
                    tx.exec("ROLLBACK TO SAVEPOINT priv_capture");
                }
                catch (const std::exception &)
                {
                }
                throw;
            }
        }

        tx.abort(); // rollback everything
        for (const auto &row : privilege_rows)
            data.push_back(row);

        // 8) Detect diffs
        for (auto const &tbl : before_tables)
        {
            if (std::find(after_tables.begin(), after_tables.end(), tbl) == after_tables.end())
                data.push_back({tbl, "table_dropped", "removed"});
        }

        // 8a) Column additions/removals
        for (auto const &tbl : before_tables)
        {
            if (after_schema.count(tbl) && before_schema.count(tbl))
            {
                auto const &bcols = before_schema[tbl];
                auto const &acols = after_schema[tbl];
                for (auto const &c : acols)
                {
                    if (std::find(bcols.begin(), bcols.end(), c) == bcols.end())
                    {
                        data.push_back({tbl, "column_added", c});
                    }
                }
                for (auto const &c : bcols)
                {
                    if (std::find(acols.begin(), acols.end(), c) == acols.end())
                    {
                        data.push_back({tbl, "column_removed", c});
                    }
                }
            }
        }

        // detect column type changes
        for (auto const &tbl : before_tables)
        {
            if (after_schema.count(tbl) && before_schema.count(tbl))
            {
                auto const &bcols = before_schema[tbl];
                auto const &acols = after_schema[tbl];
                auto const &btypes = before_types[tbl];
                auto const &atypes = after_types[tbl];
                for (size_t i = 0; i < bcols.size(); ++i)
                {
                    const auto &col = bcols[i];
                    auto it = std::find(acols.begin(), acols.end(), col);
                    if (it != acols.end())
                    {
                        size_t j = std::distance(acols.begin(), it);
                        if (btypes[i] != atypes[j])
                        {
                            data.push_back({tbl,
                                            "column_type_changed",
                                            col,
                                            btypes[i],
                                            atypes[j]});
                        }
                    }
                }
            }
        }

        // 8b) New tables & added rows
        for (auto const &tbl : after_tables)
        {
            if (std::find(before_tables.begin(), before_tables.end(), tbl) ==
                before_tables.end())
            {
                // canonicalize new-table column/type list
                {
                    auto cols = after_schema[tbl];
                    auto types = after_types[tbl];
                    std::vector<std::pair<std::string, std::string>> defs;
                    for (size_t i = 0; i < cols.size(); ++i)
                    {
                        defs.emplace_back(cols[i], types[i]);
                    }
                    std::sort(defs.begin(), defs.end(),
                              [](auto &L, auto &R)
                              { return L.first < R.first; });
                    std::ostringstream canon;
                    for (size_t i = 0; i < defs.size(); ++i)
                    {
                        canon << defs[i].first << " " << defs[i].second;
                        if (i + 1 < defs.size())
                            canon << ", ";
                    }
                    data.push_back({tbl, "table_created", canon.str()});
                }

                auto const &rows = after_state[tbl];
                if (rows.empty())
                {
                    data.push_back({tbl, "created", "Empty table created."});
                }
                else
                {
                    for (auto const &r : rows)
                    {
                        std::string str;
                        for (auto const &f : r)
                            str += f + " ";
                        data.push_back({tbl, "added", str});
                    }
                }
            }
        }

        // 8c) Row removals/additions in existing tables
        for (auto const &tbl : before_tables)
        {
            if (std::find(after_tables.begin(), after_tables.end(), tbl) !=
                after_tables.end())
            {
                auto const &brows = before_state[tbl];
                auto const &arows = after_state[tbl];
                for (auto const &r : brows)
                {
                    if (std::find(arows.begin(), arows.end(), r) == arows.end())
                    {
                        std::string str;
                        for (auto const &f : r)
                            str += f + " ";
                        data.push_back({tbl, "removed", str});
                    }
                }
                for (auto const &r : arows)
                {
                    if (std::find(brows.begin(), brows.end(), r) == brows.end())
                    {
                        std::string str;
                        for (auto const &f : r)
                            str += f + " ";
                        data.push_back({tbl, "added", str});
                    }
                }
            }
        }

        // 8d) Check constraint changes
        std::set<std::string> constraint_tables;
        for (auto const &entry : before_checks)
            constraint_tables.insert(entry.first);
        for (auto const &entry : after_checks)
            constraint_tables.insert(entry.first);

        for (auto const &tbl : constraint_tables)
        {
            static const std::vector<std::string> empty_vec;
            auto bit = before_checks.find(tbl);
            auto ait = after_checks.find(tbl);
            auto const &bcons = (bit != before_checks.end()) ? bit->second : empty_vec;
            auto const &acons = (ait != after_checks.end()) ? ait->second : empty_vec;

            for (auto const &con : acons)
            {
                if (std::find(bcons.begin(), bcons.end(), con) == bcons.end())
                {
                    data.push_back({tbl, "constraint_added", con});
                }
            }
            for (auto const &con : bcons)
            {
                if (std::find(acons.begin(), acons.end(), con) == acons.end())
                {
                    data.push_back({tbl, "constraint_removed", con});
                }
            }
        }

        // 8e) View changes
        std::set<std::string> view_names;
        for (auto const &entry : before_views)
        {
            view_names.insert(entry.first);
        }
        for (auto const &entry : after_views)
        {
            view_names.insert(entry.first);
        }

        for (auto const &view_name : view_names)
        {
            auto b_it = before_views.find(view_name);
            auto a_it = after_views.find(view_name);
            bool existed_before = b_it != before_views.end();
            bool exists_after = a_it != after_views.end();

            if (!existed_before && exists_after)
            {
                data.push_back({view_name, "view_created", a_it->second});
            }
            else if (existed_before && !exists_after)
            {
                data.push_back({view_name, "view_dropped", b_it->second});
            }
            else if (existed_before && exists_after && b_it->second != a_it->second)
            {
                std::string change_info = "expected: " + b_it->second + " | got: " + a_it->second;
                data.push_back({view_name, "view_changed", change_info});
            }
        }
    }
    catch (const sql_error &e)
    {
        error = e.what();
    }
    catch (const std::exception &e)
    {
        error = e.what();
    }

    return data;
}

bool MyPostgres::execute_query_cud(const std::string &query, std::string &error)
{
    try
    {
        work tx{conn};
        tx.exec(query);
        tx.commit();
        return true;
    }
    catch (const sql_error &e)
    {
        error = e.what();
        return false;
    }
    catch (const std::exception &e)
    {
        error = e.what();
        return false;
    }
}

std::vector<std::string>
MyPostgres::get_column_types(const std::string &table_name)
{
    std::vector<std::string> types;
    try
    {
        work tx{conn};
        auto res = tx.exec_params(
            "SELECT data_type FROM information_schema.columns "
            "WHERE table_schema=current_schema() AND table_name=$1 "
            "ORDER BY ordinal_position;",
            table_name);
        for (auto const &r : res)
        {
            types.push_back(r[0].c_str());
        }
        tx.abort();
    }
    catch (...)
    {
        // ignore
    }
    return types;
}

MyPostgres::results_info
MyPostgres::get_info(const std::vector<std::vector<std::string>> &data)
{
    results_info out;
    for (auto const &row : data)
    {
        if (row.size() >= 2)
        {
            results_info::diff d{row[0], row[1], row.size() > 2 ? row[2] : ""};
            out.diffs.push_back(d);
        }
    }
    return out;
}

Common::comparision_result MyPostgres::compare(const MyDuckDB::results_info &ref, const MyDuckDB::results_info &stu)
{
    // Reuse your DuckDB comparator
    return MyDuckDB::compare(ref, stu);
}

void MyPostgres::clear()
{
    std::string error;

    // 1) List all tables in public schema
    auto tables = execute_query_select(
        "SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname='public';",
        error);
    if (!error.empty())
        throw std::runtime_error("Failed to list tables: " + error);

    // 2) Drop each table
    for (auto &row : tables)
    {
        const std::string tbl = row[0];
        std::string sql =
            "DROP TABLE IF EXISTS \"" + tbl + "\" CASCADE;";
        if (!execute_query_cud(sql, error))
            throw std::runtime_error("Failed to drop table '" + tbl + "': " + error);
    }
}
