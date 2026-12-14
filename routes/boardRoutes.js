// express module 불러오기
const express = require('express');
// 라우터 생성
const router = express.Router();
const dbConn = require('../db/dbConnect');
const createCommentTableSql = `CREATE TABLE IF NOT EXISTS board_comment (
    idx BIGINT NOT NULL AUTO_INCREMENT,
    board_idx INT NOT NULL,
    userid VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    reg_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (idx),
    INDEX idx_board_comment_board (board_idx),
    INDEX idx_board_comment_user (userid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

router.use((req, res, next) => {
    if (!req.session.userid) {
        return res.redirect('/users/login');
    }
    return next();
});

function validIndex(value) {
    return /^\d+$/.test(String(value)) && Number(value) > 0;
}

function listUrl(page, searchType, keyword) {
    const params = new URLSearchParams();
    if (searchType && keyword) {
        params.set('type', searchType);
        params.set('keyword', keyword);
    }
    const query = params.toString();
    return `/board/list/${page}${query ? `?${query}` : ''}`;
}

function viewUrl(idx, page, searchType, keyword) {
    const params = new URLSearchParams({ page: String(page) });
    if (searchType && keyword) {
        params.set('type', searchType);
        params.set('keyword', keyword);
    }
    return `/board/view/${idx}?${params.toString()}`;
}

function getSearch(req) {
    const allowedTypes = ['title', 'content', 'userid'];
    const type = req.query.type || (req.body && req.body.type);
    const value = req.query.keyword || (req.body && req.body.keyword);
    const searchType = allowedTypes.includes(type) ? type : '';
    const keyword = typeof value === 'string' ? value.trim() : '';
    return { searchType: keyword ? searchType : '', keyword };
}

function searchCondition(searchType, keyword) {
    if (!searchType || !keyword) {
        return { sql: '', values: [] };
    }
    return {
        sql: ` where ${searchType} like ?`,
        values: [`%${keyword}%`]
    };
}

// 글쓰기
router.route('/write')
.get((req, res) => {
    return res.render('write', { userid: req.session.userid });
})
.post(async (req, res) => {
    const { title, content } = req.body;
    const userid = req.session.userid;
    if (typeof title !== 'string' || !title.trim() ||
        typeof content !== 'string' || !content.trim()) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }

    try {
        const sql = 'insert into board values(NULL, ?, ?, ?, 0, now(), ?)';
        const [result] = await dbConn.query(sql, [userid, title.trim(), content, '']);
        return res.redirect(`/board/view/${result.insertId}`);
    } catch (err) {
        console.error('글 등록 쿼리 실행 오류:', err);
        return res.status(500).send('글 등록 오류');
    }
});

// 글 목록
router.route('/list{/*page}')
.get(async (req, res) => {
    const requestedPage = req.params.page === undefined ? 0 : Number(req.params.page);
    const pageCount = 5;
    const { searchType, keyword } = getSearch(req);
    const condition = searchCondition(searchType, keyword);

    if (!Number.isInteger(requestedPage) || requestedPage < 0) {
        return res.status(400).send('잘못된 페이지입니다.');
    }

    try {
        const [countRows] = await dbConn.query(
            `select count(*) as cnt from board${condition.sql}`,
            condition.values
        );
        const totalCount = Number(countRows[0].cnt);
        const totalPage = Math.ceil(totalCount / pageCount);
        const page = totalPage === 0 ? 0 : Math.min(requestedPage, totalPage - 1);
        const offset = page * pageCount;
        const [rows] = await dbConn.query(
            `select idx, userid, title, reg_date, hit from board${condition.sql} order by idx desc limit ?, ?`,
            [...condition.values, offset, pageCount]
        );
        return res.render('list', {
            rows,
            page,
            totalPage,
            searchType,
            keyword,
            userid: req.session.userid,
            sessionName: req.session.name
        });
    } catch (err) {
        console.error('게시판 목록 조회 오류:', err);
        return res.status(500).send('게시판 목록 조회 오류');
    }
});

// 글 보기 및 댓글 목록
router.route('/view/:idx')
.get(async (req, res) => {
    const { idx } = req.params;
    const page = /^\d+$/.test(req.query.page) ? Number(req.query.page) : 0;
    const { searchType, keyword } = getSearch(req);
    if (!validIndex(idx)) {
        return res.status(400).send('잘못된 글번호입니다.');
    }

    try {
        const [rows] = await dbConn.query('select * from board where idx = ?', [idx]);
        if (rows.length === 0) {
            return res.status(404).send('글이 존재하지 않습니다.');
        }

        const row = rows[0];
        if (row.userid !== req.session.userid) {
            await dbConn.query('update board set hit = hit + 1 where idx = ?', [idx]);
            row.hit = Number(row.hit) + 1;
        }

        let comments = [];
        try {
            const [commentRows] = await dbConn.query(
                'select idx, userid, content, reg_date from board_comment where board_idx = ? order by idx',
                [idx]
            );
            comments = commentRows;
        } catch (err) {
            console.error(`${idx} 댓글 목록 조회 오류 (board_comment 스키마 확인 필요):`, err);
        }
        return res.render('view', {
            row,
            comments,
            page,
            userid: req.session.userid,
            searchType,
            keyword,
            listUrl: listUrl(page, searchType, keyword)
        });
    } catch (err) {
        console.error(`${idx} 글번호 조회 오류:`, err);
        return res.status(500).send('글 조회 오류');
    }
})
.post(async (req, res) => {
    const { idx } = req.params;
    const { content } = req.body;
    const page = /^\d+$/.test(req.body.page) ? Number(req.body.page) : 0;
    const { searchType, keyword } = getSearch(req);
    if (!validIndex(idx) || typeof content !== 'string' || !content.trim()) {
        return res.status(400).send('댓글 내용을 입력해 주세요.');
    }

    try {
        const [rows] = await dbConn.query('select idx from board where idx = ?', [idx]);
        if (rows.length === 0) {
            return res.status(404).send('글이 존재하지 않습니다.');
        }
        await dbConn.query(createCommentTableSql);
        await dbConn.query(
            'insert into board_comment (board_idx, userid, content, reg_date) values (?, ?, ?, now())',
            [idx, req.session.userid, content.trim()]
        );
        return res.redirect(viewUrl(idx, page, searchType, keyword));
    } catch (err) {
        console.error(`${idx} 댓글 등록 오류 (code: ${err.code || 'unknown'}): ${err.message || err}`);
        return res.status(500).send('댓글 등록 오류');
    }
});

// 댓글 삭제 (본인 댓글만)
router.post('/comment/:commentIdx/delete', async (req, res) => {
    const { commentIdx } = req.params;
    const { idx } = req.body;
    const page = /^\d+$/.test(req.body.page) ? Number(req.body.page) : 0;
    const { searchType, keyword } = getSearch(req);
    if (!validIndex(commentIdx) || !validIndex(idx)) {
        return res.status(400).send('잘못된 번호입니다.');
    }

    try {
        await dbConn.query(
            'delete from board_comment where idx = ? and board_idx = ? and userid = ?',
            [commentIdx, idx, req.session.userid]
        );
        return res.redirect(viewUrl(idx, page, searchType, keyword));
    } catch (err) {
        console.error(`${commentIdx} 댓글 삭제 오류:`, err);
        return res.status(500).send('댓글 삭제 오류');
    }
});

// 글 수정
router.route('/edit/:idx')
.get(async (req, res) => {
    const { idx } = req.params;
    if (!validIndex(idx)) {
        return res.status(400).send('잘못된 글번호입니다.');
    }

    try {
        const [rows] = await dbConn.query('select * from board where idx = ?', [idx]);
        if (rows.length === 0) {
            return res.status(404).send('글이 존재하지 않습니다.');
        }
        if (rows[0].userid !== req.session.userid) {
            return res.status(403).send('작성자만 글을 수정할 수 있습니다.');
        }
        const { searchType, keyword } = getSearch(req);
        return res.render('edit', {
            row: rows[0],
            page: /^\d+$/.test(req.query.page) ? Number(req.query.page) : 0,
            searchType,
            keyword
        });
    } catch (err) {
        console.error(`${idx} 글 조회 오류:`, err);
        return res.status(500).send('글 조회 오류');
    }
})
.post(async (req, res) => {
    const { idx } = req.params;
    const { title, content } = req.body;
    if (!validIndex(idx) || typeof title !== 'string' || !title.trim() ||
        typeof content !== 'string' || !content.trim()) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }

    try {
        const [result] = await dbConn.query(
            'update board set title = ?, content = ? where idx = ? and userid = ?',
            [title.trim(), content, idx, req.session.userid]
        );
        if (result.affectedRows === 0) {
            const [rows] = await dbConn.query('select userid from board where idx = ?', [idx]);
            if (rows.length === 0) {
                return res.status(404).send('글이 존재하지 않습니다.');
            }
            if (rows[0].userid !== req.session.userid) {
                return res.status(403).send('작성자만 글을 수정할 수 있습니다.');
            }
        }
        const page = /^\d+$/.test(req.body.page) ? Number(req.body.page) : 0;
        const { searchType, keyword } = getSearch(req);
        return res.redirect(listUrl(page, searchType, keyword));
    } catch (err) {
        console.error('업데이트 쿼리 실행 오류:', err);
        return res.status(500).send('글 수정 오류');
    }
});

// 글 삭제
router.route('/del/:idx')
.get(async (req, res) => {
    const { idx } = req.params;
    if (!validIndex(idx)) {
        return res.status(400).send('잘못된 글번호입니다.');
    }
    try {
        const [rows] = await dbConn.query('select * from board where idx = ?', [idx]);
        if (rows.length === 0) {
            return res.status(404).send('글이 존재하지 않습니다.');
        }
        if (rows[0].userid !== req.session.userid) {
            return res.status(403).send('작성자만 글을 삭제할 수 있습니다.');
        }
        const { searchType, keyword } = getSearch(req);
        return res.render('del', {
            idx,
            page: /^\d+$/.test(req.query.page) ? Number(req.query.page) : 0,
            searchType,
            keyword
        });
    } catch (err) {
        console.error(`${idx} 글 조회 오류:`, err);
        return res.status(500).send('글 조회 오류');
    }
})
.post(async (req, res) => {
    const { idx } = req.params;
    if (!validIndex(idx)) {
        return res.status(400).send('잘못된 글번호입니다.');
    }
    try {
        const [result] = await dbConn.query(
            'delete from board where idx = ? and userid = ?',
            [idx, req.session.userid]
        );
        if (result.affectedRows === 0) {
            const [rows] = await dbConn.query('select idx from board where idx = ?', [idx]);
            return res.status(rows.length ? 403 : 404).send(rows.length
                ? '작성자만 글을 삭제할 수 있습니다.'
                : '글이 존재하지 않습니다.');
        }
        await dbConn.query('delete from board_comment where board_idx = ?', [idx]);
        const page = /^\d+$/.test(req.body.page) ? Number(req.body.page) : 0;
        const { searchType, keyword } = getSearch(req);
        return res.redirect(listUrl(page, searchType, keyword));
    } catch (err) {
        console.error('삭제 쿼리 실행 오류:', err);
        return res.status(500).send('글 삭제 오류');
    }
});

module.exports = router;
