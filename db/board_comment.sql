CREATE TABLE IF NOT EXISTS board_comment (
    idx BIGINT NOT NULL AUTO_INCREMENT,
    board_idx INT NOT NULL,
    userid VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    reg_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (idx),
    INDEX idx_board_comment_board (board_idx),
    INDEX idx_board_comment_user (userid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
