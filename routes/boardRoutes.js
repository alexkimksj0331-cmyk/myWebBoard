// express module 불러오기
const express = require('express');
// 라우터 생성
const router = express.Router();
// 라우팅 설정
router.route('/write')
.get((req,res)=>{
    res.render('write');
})
.post(async(req,res)=>{
 // post data 얻기
    const {userid, title, content} = req.body;
    if( !userid || !title || !content ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
}
    
    // mysql 모듈 불러오기
    const dbConn = require('../db/dbConnect');
    
    // 글 등록
    try{
        let sql = `insert into board values(NULL,'${userid}','${title}','${content}',0,now(),'')`;
        let [results] = await dbConn.query(sql);
        console.log('글 등록 성공:', results);
        return res.render('write_res', {error:false});
    } catch(err) {
        console.error('쿼리 실행 오류:', err);
        return res.status(400).send('쿼리 실행 오류');
    }
   
});

module.exports = router;