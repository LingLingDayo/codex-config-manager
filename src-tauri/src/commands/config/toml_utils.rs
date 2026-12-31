/// 解析单行 TOML 字符串或标量值，去除外层引号、反转义双引号转义序列或剥离尾随注释
pub fn parse_toml_string_value(raw_val: &str) -> String {
    let raw_val = raw_val.trim();
    if let Some(rest) = raw_val.strip_prefix('"') {
        let mut out = String::new();
        let mut chars = rest.chars();
        while let Some(c) = chars.next() {
            match c {
                '\\' => {
                    if let Some(next) = chars.next() {
                        match next {
                            '\\' => out.push('\\'),
                            '"' => out.push('"'),
                            'n' => out.push('\n'),
                            'r' => out.push('\r'),
                            't' => out.push('\t'),
                            other => {
                                out.push('\\');
                                out.push(other);
                            }
                        }
                    } else {
                        out.push('\\');
                    }
                }
                '"' => break,
                other => out.push(other),
            }
        }
        out
    } else if let Some(rest) = raw_val.strip_prefix('\'') {
        rest.split('\'').next().unwrap_or("").to_string()
    } else {
        raw_val.split('#').next().unwrap_or("").trim().to_string()
    }
}

/// 解析单行 TOML 无符号正整数字段，去除行尾注释并兼容下划线数字分隔符
pub fn parse_toml_u64_value(raw_val: &str) -> Option<u64> {
    let without_comment = raw_val.split('#').next().unwrap_or("").trim();
    if without_comment.is_empty()
        || without_comment.starts_with('"')
        || without_comment.starts_with('\'')
    {
        return None;
    }
    let normalized = without_comment.replace('_', "");
    normalized.parse::<u64>().ok().filter(|&v| v > 0)
}

/// 判断某行去除注释后的键名是否严格等于 target_key
pub fn is_line_exact_key(line: &str, target_key: &str) -> bool {
    let trimmed = line.trim();
    let without_comment = trimmed.trim_start_matches('#').trim();
    if let Some((k, _)) = without_comment.split_once('=') {
        k.trim() == target_key
    } else {
        false
    }
}

/// 按原文本的换行符与末尾换行风格拼接行，避免无谓改动无关行尾格式
pub fn join_lines_preserving_style(original: &str, lines: &[String]) -> String {
    let sep = if original.contains("\r\n") {
        "\r\n"
    } else if original.contains('\n') {
        "\n"
    } else {
        "\r\n"
    };
    let mut result = lines.join(sep);
    if original.ends_with('\n') && !lines.is_empty() {
        result.push_str(sep);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_string_value_and_exact_key() {
        assert_eq!(parse_toml_string_value("\"gpt-5.6-sol\""), "gpt-5.6-sol");
        assert_eq!(parse_toml_string_value("'gpt-5.6-sol'"), "gpt-5.6-sol");
        assert_eq!(
            parse_toml_string_value("\"C:\\\\Users\\\\demo\\\\.codex\\\\ccm-model-catalog.json\""),
            "C:\\Users\\demo\\.codex\\ccm-model-catalog.json"
        );
        assert_eq!(parse_toml_string_value("high # 思考强度"), "high");

        assert!(is_line_exact_key("model = \"gpt-5.6-sol\"", "model"));
        assert!(is_line_exact_key("# model = \"gpt-5.6-sol\"", "model"));
        assert!(!is_line_exact_key("review_model = \"deepseek\"", "model"));
        assert!(!is_line_exact_key("model_provider = \"custom\"", "model"));
        assert!(!is_line_exact_key("model_catalog_json = \"x.json\"", "model"));
    }

    #[test]
    fn test_parse_toml_u64_value() {
        assert_eq!(parse_toml_u64_value("272000"), Some(272000));
        assert_eq!(parse_toml_u64_value("272_000"), Some(272000));
        assert_eq!(parse_toml_u64_value("244800 # compact"), Some(244800));
        assert_eq!(parse_toml_u64_value("0"), None);
        assert_eq!(parse_toml_u64_value("-1"), None);
        assert_eq!(parse_toml_u64_value("\"272000\""), None);
        assert_eq!(parse_toml_u64_value("abc"), None);
    }

    #[test]
    fn test_join_lines_preserving_style() {
        let lines = vec!["a = 1".to_string(), "b = 2".to_string()];
        assert_eq!(
            join_lines_preserving_style("a = 1\nb = 2\n", &lines),
            "a = 1\nb = 2\n"
        );
        assert_eq!(
            join_lines_preserving_style("a = 1\r\nb = 2", &lines),
            "a = 1\r\nb = 2"
        );
        assert_eq!(
            join_lines_preserving_style("a = 1\r\nb = 2\r\n", &lines),
            "a = 1\r\nb = 2\r\n"
        );
        assert_eq!(join_lines_preserving_style("", &lines), "a = 1\r\nb = 2");
        assert_eq!(join_lines_preserving_style("a = 1\n", &[]), "");
    }
}
