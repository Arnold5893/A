import nodemailer from 'nodemailer';
export async function sendLoginCode(email:string,otp:string){
 const {SMTP_HOST,SMTP_USER,SMTP_PASSWORD}=process.env;if(!SMTP_HOST||!SMTP_USER||!SMTP_PASSWORD)throw new Error('验证码邮件服务尚未配置');
 const port=Number(process.env.SMTP_PORT??465);if(port!==465&&port!==587)throw new Error('SMTP 必须使用 TLS 端口');
 const transport=nodemailer.createTransport({host:SMTP_HOST,port,secure:port===465,requireTLS:true,auth:{user:SMTP_USER,pass:SMTP_PASSWORD},connectionTimeout:10000,socketTimeout:15000});
 await transport.sendMail({from:SMTP_USER,to:email,subject:'A 共享登录验证码',text:`你的 A 共享登录验证码是：${otp}。有效期 5 分钟。请勿向他人提供。若非本人操作，请忽略。`});
}
