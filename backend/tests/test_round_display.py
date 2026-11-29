def test_agent_round_labels_only_change_in_response_copy():
    from app import read_view

    saved = {"result": {"reason": "采用第二轮方案A", "summary": ["第一轮通过，第 2 轮补齐"], "answer": "第 2 轮"},
             "result_json": '{"reason":"第一次采用第1轮"}', "round": 2}
    assert read_view.agent_round_display(saved) == {
        "result": {"reason": "采用 R2-A", "summary": ["Round 1 通过，Round 2 补齐"], "answer": "第 2 轮"},
        "result_json": '{"reason":"第一次采用第1轮"}', "round": 2,
    }
    assert saved["result"]["reason"] == "采用第二轮方案A"
